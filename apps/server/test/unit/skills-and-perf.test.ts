import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ProviderConcurrencyPool } from '../../src/engine/concurrency.ts';
import { changedFiles, snapshotFiles } from '../../src/skills/file-changes.ts';
import { clearSkillCache, loadVerifiedSkill } from '../../src/skills/loader.ts';
import { parseSkillFile } from '../../src/skills/manifest.ts';
import { mcpPoolKey } from '../../src/skills/mcp.ts';
import {
  compareSemver,
  fallbackSkillDraft,
  findBundledSkillUpdates,
  installSkillFromInput,
  nextPatchVersion,
  serializeSkillMarkdown,
} from '../../src/skills/studio.ts';
import { fileTools } from '../../src/skills/tools/files.ts';

const BUNDLED_DIR = fileURLToPath(new URL('../../../../examples/skills', import.meta.url));
const temps: string[] = [];

async function makeTemp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(async () => {
  clearSkillCache();
  while (temps.length) {
    const dir = temps.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('edit_file and search_files tools', () => {
  it('applies exact search-and-replace edits and catches ambiguous or missing targets', async () => {
    const ws = await makeTemp('gantrix-edit-');
    await writeFile(join(ws, 'app.ts'), 'const a = 1;\nconst b = 1;\n', 'utf8');
    const tools = fileTools(ws);
    const edit = tools.find((t) => t.name === 'edit_file');
    const search = tools.find((t) => t.name === 'search_files');
    expect(edit).toBeDefined();
    expect(search).toBeDefined();

    // Ambiguous without replaceAll
    const ambig = String(
      await edit!.invoke({ path: 'app.ts', target: '= 1;', replacement: '= 2;' }),
    );
    expect(ambig).toContain('appears 2 times');

    // Unique match succeeds
    const ok = String(
      await edit!.invoke({ path: 'app.ts', target: 'const b = 1;', replacement: 'const b = 42;' }),
    );
    expect(ok).toContain('Updated app.ts');
    expect(await readFile(join(ws, 'app.ts'), 'utf8')).toBe('const a = 1;\nconst b = 42;\n');

    // search_files locates edited line and skips node_modules
    await mkdir(join(ws, 'node_modules/pkg'), { recursive: true });
    await writeFile(join(ws, 'node_modules/pkg/index.js'), 'const b = 42;\n', 'utf8');
    const found = String(await search!.invoke({ query: '42' }));
    expect(found).toBe('app.ts:2: const b = 42;');
  });
});

describe('Bundled skills and Skill Studio', () => {
  it('parses every bundled SKILL.md cleanly, including new coding-team skills', async () => {
    const dirs = (await readdir(BUNDLED_DIR, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    expect(dirs).toEqual(
      expect.arrayContaining([
        'exec-engineer',
        'exec-cto',
        'exec-cpo',
        'exec-designer',
        'workspace-files',
        'git-workflow',
        'qa-tester',
        'code-reviewer',
      ]),
    );
    for (const name of dirs) {
      const raw = await readFile(join(BUNDLED_DIR, name, 'SKILL.md'), 'utf8');
      const parsed = parseSkillFile(raw);
      expect(parsed.name).toBe(name);
      expect(parsed.description.length).toBeGreaterThan(5);
    }
  });

  it('serializes, auto-bumps patch versions, installs from studio input, and detects updates', async () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(nextPatchVersion('1.0.0', ['1.0.1'])).toBe('1.0.2');

    const md = serializeSkillMarkdown({
      name: 'sql-tuning',
      description: 'Optimizes Postgres queries.',
      version: '1.0.0',
      tools: ['read_file', 'edit_file', 'search_files'],
      instructions: 'Check EXPLAIN ANALYZE before adding indexes.',
    });
    const parsed = parseSkillFile(md);
    expect(parsed.manifest.tools).toEqual(['read_file', 'edit_file', 'search_files']);

    const skillsDir = await makeTemp('gantrix-studio-');
    const installed = await installSkillFromInput(
      {
        name: 'sql-tuning',
        description: 'Optimizes Postgres queries.',
        version: '1.0.0',
        tools: ['read_file', 'search_files'],
        instructions: 'Inspect indexes first.',
      },
      skillsDir,
    );

    // Verified skill cache returns cached result and still detects tampering on disk
    const loaded1 = await loadVerifiedSkill(installed);
    const loaded2 = await loadVerifiedSkill(installed);
    expect(loaded1.name).toBe('sql-tuning');
    expect(loaded2.instructions).toBe('Inspect indexes first.');

    await writeFile(join(installed.sourcePath, 'SKILL.md'), `${md}\n# tampered`, 'utf8');
    await expect(loadVerifiedSkill(installed)).rejects.toThrow(/changed on disk/);

    // Bundled update detection sees outdated exec-engineer and missing git-workflow
    const updates = await findBundledSkillUpdates(
      [{ id: 'old-id', name: 'exec-engineer', version: '1.0.0' }],
      BUNDLED_DIR,
    );
    expect(updates.find((u) => u.name === 'exec-engineer')?.action).toBe('update');
    expect(updates.find((u) => u.name === 'git-workflow')?.action).toBe('install');

    const draft = fallbackSkillDraft('Run Vitest tests and inspect git diffs');
    expect(draft.tools).toContain('shell');
    expect(draft.tools).toContain('edit_file');
  });
});

describe('Performance primitives: ProviderConcurrencyPool, MCP pool keys, parallel snapshots', () => {
  it('isolates local Ollama GPU slots from parallel cloud provider slots', async () => {
    const pool = new ProviderConcurrencyPool(1);
    const releaseLocal1 = await pool.acquire('ollama');

    // A second local Ollama step must wait
    let secondLocalAcquired = false;
    const waitingLocal = pool.acquire('ollama').then((rel) => {
      secondLocalAcquired = true;
      return rel;
    });

    // Meanwhile Gemini and Anthropic acquire immediately without blocking on local GPU
    const releaseGemini = await pool.acquire('gemini');
    const releaseClaude = await pool.acquire('anthropic');
    await Promise.resolve();
    expect(secondLocalAcquired).toBe(false);

    releaseLocal1();
    const releaseLocal2 = await waitingLocal;
    expect(secondLocalAcquired).toBe(true);

    releaseLocal2();
    releaseGemini();
    releaseClaude();
  });

  it('produces order-independent MCP pool keys and tracks parallel file snapshots', async () => {
    const k1 = mcpPoolKey(
      {
        a: { command: 'npx', args: ['-y', 'a'] },
        b: { command: 'npx', args: ['-y', 'b'] },
      },
      '/tmp/ws',
    );
    const k2 = mcpPoolKey(
      {
        b: { command: 'npx', args: ['-y', 'b'] },
        a: { command: 'npx', args: ['-y', 'a'] },
      },
      '/tmp/ws',
    );
    expect(k1).toBe(k2);

    const ws = await makeTemp('gantrix-snap-');
    await writeFile(join(ws, 'one.txt'), 'hello', 'utf8');
    const before = await snapshotFiles(ws);
    await writeFile(join(ws, 'two.txt'), 'world', 'utf8');
    const diff = await changedFiles(ws, before);
    expect(diff).toEqual(['two.txt']);
  });
});
