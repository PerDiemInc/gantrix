import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BundledSkillUpdateDto, McpServerConfig, SkillDraftDto } from '@gantrix/shared';
import { stringify as stringifyYaml } from 'yaml';
import { type InstalledSkill, installSkill } from './loader.ts';
import { parseSkillFile } from './manifest.ts';
import { pathExists } from './workspace.ts';

export interface SkillEditorInput {
  name: string;
  description: string;
  version: string;
  tools: string[];
  autoApprove?: string[];
  mcpServers?: Record<string, McpServerConfig>;
  instructions: string;
}

/** Rough token estimate (~4 chars per token) so users see local-model context impact live. */
export const estimateTokens = (text: string): number => Math.max(1, Math.ceil(text.length / 4));

/** Compares two semver strings (`a > b` -> positive, `a < b` -> negative, equal -> 0). */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Increments patch version until it doesn't collide with any existing version string. */
export function nextPatchVersion(current: string, existing: Iterable<string> = []): string {
  const taken = new Set(existing);
  const parts = current.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const major = parts[0] ?? 1;
  const minor = parts[1] ?? 0;
  let patch = (parts[2] ?? 0) + 1;
  while (taken.has(`${major}.${minor}.${patch}`)) patch++;
  return `${major}.${minor}.${patch}`;
}

/** Serializes structured Skill Studio fields into valid SKILL.md YAML frontmatter + body. */
export function serializeSkillMarkdown(input: SkillEditorInput): string {
  const fm: Record<string, unknown> = {
    name: input.name.trim().toLowerCase(),
    description: input.description.trim(),
    version: input.version.trim() || '1.0.0',
  };
  if (input.tools.length) fm.tools = [...new Set(input.tools)];
  if (input.autoApprove?.length) fm['auto-approve'] = [...new Set(input.autoApprove)];
  if (input.mcpServers && Object.keys(input.mcpServers).length) {
    fm['mcp-servers'] = Object.fromEntries(
      Object.entries(input.mcpServers).map(([k, s]) => [
        k,
        {
          command: s.command,
          args: s.args,
          ...(s.env && Object.keys(s.env).length ? { env: s.env } : {}),
          ...(s.timeoutSeconds ? { 'timeout-seconds': s.timeoutSeconds } : {}),
        },
      ]),
    );
  }
  const yaml = stringifyYaml(fm, { lineWidth: 120 }).trimEnd();
  const body = input.instructions.trim();
  const markdown = `---\n${yaml}\n---\n${body ? `${body}\n` : ''}`;
  // Validate immediately with the canonical parser so invalid names/tools fail before writing.
  parseSkillFile(markdown);
  return markdown;
}

/** Writes a newly created or edited skill into a temporary folder and installs it atomically. */
export async function installSkillFromInput(
  input: SkillEditorInput,
  skillsDir: string,
): Promise<InstalledSkill> {
  const markdown = serializeSkillMarkdown(input);
  const stage = await mkdtemp(join(tmpdir(), 'gantrix-skill-studio-'));
  try {
    await writeFile(join(stage, 'SKILL.md'), markdown, 'utf8');
    return await installSkill(stage, skillsDir);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

/** Lists bundled skills under `examples/skills/` that are either new or newer than installed. */
export async function findBundledSkillUpdates(
  installed: readonly { id: string; name: string; version: string }[],
  bundledDir: string,
): Promise<BundledSkillUpdateDto[]> {
  if (!(await pathExists(bundledDir))) return [];
  const entries = await readdir(bundledDir, { withFileTypes: true }).catch(() => []);
  const latestInstalled = new Map<string, { id: string; version: string }>();
  for (const row of installed) {
    const prev = latestInstalled.get(row.name);
    if (!prev || compareSemver(row.version, prev.version) > 0) {
      latestInstalled.set(row.name, { id: row.id, version: row.version });
    }
  }

  const updates: BundledSkillUpdateDto[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillPath = join(bundledDir, entry.name, 'SKILL.md');
    const raw = await readFile(skillPath, 'utf8').catch(() => null);
    if (!raw) continue;
    try {
      const parsed = parseSkillFile(raw);
      const current = latestInstalled.get(parsed.name);
      if (!current) {
        updates.push({
          name: parsed.name,
          description: parsed.description,
          availableVersion: parsed.version,
          installedId: null,
          installedVersion: null,
          action: 'install',
        });
      } else if (compareSemver(parsed.version, current.version) > 0) {
        updates.push({
          name: parsed.name,
          description: parsed.description,
          availableVersion: parsed.version,
          installedId: current.id,
          installedVersion: current.version,
          action: 'update',
        });
      }
    } catch {
      // ignore malformed example folders
    }
  }
  return updates.sort((a, b) => a.name.localeCompare(b.name));
}

/** Deterministic fallback skill draft if no LLM is reachable, or parser for AI-generated drafts. */
export function fallbackSkillDraft(prompt: string): SkillDraftDto {
  const clean = prompt.trim();
  const slug =
    clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'custom-skill';
  const wantsShell = /\b(test|build|lint|git|shell|cli|run|deploy|docker|terraform)\b/i.test(clean);
  const wantsWeb = /\b(web|search|fetch|docs|url|http|research)\b/i.test(clean);
  const tools = [
    'read_file',
    'write_file',
    'edit_file',
    'search_files',
    'list_files',
    ...(wantsWeb ? ['web_fetch'] : []),
    ...(wantsShell ? ['shell'] : []),
  ];
  return {
    name: slug,
    description: clean.slice(0, 180),
    tools,
    instructions: [
      `You specialize in: ${clean}.`,
      '',
      '## Workflow',
      '1. Inspect relevant workspace files first with list_files, search_files, and read_file.',
      '2. Prefer edit_file for focused updates to existing files and write_file for new artifacts.',
      '3. Verify your work thoroughly before reporting completion.',
      '',
      '## Output',
      'Summarize the files changed, checks run, and any remaining assumptions or follow-ups.',
    ].join('\n'),
  };
}
