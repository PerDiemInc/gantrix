import { readFile, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MODEL,
  type McpServerConfig,
  SKILL_SEARCH_SOURCES,
  type SkillSearchSource,
} from '@gantrix/shared';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { agentSkills, connections, skills } from '../../db/schema.ts';
import { modelDefaults } from '../../engine/deps.ts';
import { resolveHeaders, resolveModelSpec } from '../../models/connections.ts';
import { createChatModel } from '../../models/provider.ts';
import { checksumDir, installSkill } from '../../skills/loader.ts';
import { parseSkillFile } from '../../skills/manifest.ts';
import {
  defaultSkillFetch,
  lookupSkill,
  PreviewStore,
  SkillSourceError,
  withGithubAuth,
} from '../../skills/remote.ts';
import { SkillSearcher } from '../../skills/search.ts';
import {
  estimateTokens,
  fallbackSkillDraft,
  findBundledSkillUpdates,
  installSkillFromInput,
  nextPatchVersion,
} from '../../skills/studio.ts';
import { BUILTIN_TOOL_NAMES } from '../../skills/tools/index.ts';
import { walk } from '../../skills/workspace.ts';
import { HttpError, IdParams, notFound, parse } from '../http.ts';
import type { ApiDeps } from '../server.ts';

const BUNDLED_SKILLS_DIR = fileURLToPath(
  new URL('../../../../../examples/skills', import.meta.url),
);

const InstallSkill = z.object({
  path: z.string().refine(isAbsolute, 'path must be an absolute path to a folder with a SKILL.md'),
});

const LookupSkill = z.object({ url: z.string().trim().min(1).max(2_000) });
const SearchQuery = z.object({
  q: z.string().trim().max(200).default(''),
  sources: z
    .string()
    .optional()
    .transform((s) =>
      s
        ? s
            .split(',')
            .map((x) => x.trim())
            .filter((x): x is SkillSearchSource =>
              (SKILL_SEARCH_SOURCES as readonly string[]).includes(x),
            )
        : [...SKILL_SEARCH_SOURCES],
    ),
});
const InstallOnline = z.object({
  previewId: z.string().min(1).max(64),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
});

const McpServerInput = z.object({
  command: z.string().trim().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).optional(),
  timeoutSeconds: z.number().int().min(1).max(7200).optional(),
});

const CreateOrEditSkill = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'name must be lowercase letters, digits and dashes'),
  description: z.string().trim().min(1).max(1_000),
  version: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
  tools: z.array(z.string()).default([]),
  autoApprove: z.array(z.string()).default([]),
  mcpServers: z.record(z.string().regex(/^[a-z0-9-]{1,32}$/), McpServerInput).default({}),
  instructions: z.string().max(20_000).default(''),
});

const UpgradeBundled = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
});

const DraftSkill = z.object({
  prompt: z.string().trim().min(4).max(2_000),
});

const TestSkillBody = z.object({
  instructions: z.string().max(20_000),
  description: z.string().max(1_000).default(''),
  prompt: z.string().trim().min(1).max(4_000),
  connectionId: z.uuid().nullable().optional(),
  model: z.string().trim().min(1).max(200).nullable().optional(),
});

const normalizeMcpServers = (
  input: Record<
    string,
    {
      command: string;
      args: string[];
      env?: Record<string, string> | undefined;
      timeoutSeconds?: number | undefined;
    }
  >,
): Record<string, McpServerConfig> =>
  Object.fromEntries(
    Object.entries(input).map(([k, s]) => [
      k,
      {
        command: s.command,
        args: s.args,
        ...(s.env ? { env: s.env } : {}),
        ...(s.timeoutSeconds !== undefined ? { timeoutSeconds: s.timeoutSeconds } : {}),
      },
    ]),
  );

export function skillRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const { db, config } = deps;
  const store = new PreviewStore(config.GANTRIX_SKILLS_DIR);
  const searcher = new SkillSearcher();

  async function githubAuth(): Promise<{
    authorization: string | null;
    connection: string | null;
  }> {
    const [c] = await db
      .select()
      .from(connections)
      .where(eq(connections.provider, 'github'))
      .orderBy(asc(connections.name))
      .limit(1);
    if (!c) return { authorization: null, connection: null };
    try {
      const authorization = resolveHeaders(c.headers).Authorization ?? null;
      return { authorization, connection: authorization ? c.name : null };
    } catch {
      return { authorization: null, connection: null };
    }
  }
  const fetcher = async () => {
    const auth = await githubAuth();
    return {
      ...auth,
      fetch: withGithubAuth(deps.skillFetch ?? defaultSkillFetch, auth.authorization),
    };
  };
  app.addHook('onReady', () => store.startFresh());

  app.get('/api/skills', async () => db.select().from(skills).orderBy(asc(skills.name)));

  /** Lists available bundled starter skill updates and newly added starter skills. */
  app.get('/api/skills/updates', async () => {
    const installed = await db
      .select({ id: skills.id, name: skills.name, version: skills.version })
      .from(skills);
    return findBundledSkillUpdates(installed, BUNDLED_SKILLS_DIR);
  });

  /** Returns full details + raw SKILL.md for inspecting or editing an installed skill. */
  app.get('/api/skills/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const skill = await db.query.skills.findFirst({ where: eq(skills.id, id) });
    if (!skill) throw notFound('Skill');
    const rawMarkdown = await readFile(join(skill.sourcePath, 'SKILL.md'), 'utf8').catch(() => '');
    let instructions = '';
    try {
      instructions = parseSkillFile(rawMarkdown).instructions;
    } catch {
      instructions = rawMarkdown;
    }
    const entries = await walk(skill.sourcePath, new Set(['.git', 'node_modules']), 100).catch(
      () => [],
    );
    const agentCount = await db.$count(agentSkills, eq(agentSkills.skillId, skill.id));
    return {
      ...skill,
      createdAt: skill.createdAt.toISOString(),
      instructions,
      rawMarkdown,
      files: entries.filter((e) => e.kind === 'file').map((e) => e.path),
      estimatedTokens: estimateTokens(rawMarkdown),
      agentCount,
    };
  });

  /** Creates a brand-new skill directly from Skill Studio inputs. */
  app.post('/api/skills/create', async (request, reply) => {
    const body = parse(CreateOrEditSkill, request.body);
    const installed = await installSkillFromInput(
      {
        name: body.name,
        description: body.description,
        version: body.version ?? '1.0.0',
        tools: body.tools,
        autoApprove: body.autoApprove,
        mcpServers: normalizeMcpServers(body.mcpServers),
        instructions: body.instructions,
      },
      config.GANTRIX_SKILLS_DIR,
    ).catch((error: Error) => {
      throw new HttpError(400, error.message);
    });
    const [row] = await db
      .insert(skills)
      .values({
        name: installed.name,
        version: installed.version,
        description: installed.description,
        sourcePath: installed.sourcePath,
        checksum: installed.checksum,
        manifest: installed.manifest,
      })
      .returning();
    return reply.code(201).send(row);
  });

  /**
   * Edits an existing skill: auto-bumps the patch version, installs a fresh checksummed version,
   * and atomically migrates every agent attached to the old version onto the new one.
   */
  app.put('/api/skills/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const current = await db.query.skills.findFirst({ where: eq(skills.id, id) });
    if (!current) throw notFound('Skill');
    const body = parse(CreateOrEditSkill, request.body);
    const existingVersions = (
      await db.select({ version: skills.version }).from(skills).where(eq(skills.name, body.name))
    ).map((r) => r.version);
    const nextVersion =
      body.version && !existingVersions.includes(body.version)
        ? body.version
        : nextPatchVersion(current.version, existingVersions);

    const installed = await installSkillFromInput(
      {
        name: body.name,
        description: body.description,
        version: nextVersion,
        tools: body.tools,
        autoApprove: body.autoApprove,
        mcpServers: normalizeMcpServers(body.mcpServers),
        instructions: body.instructions,
      },
      config.GANTRIX_SKILLS_DIR,
    ).catch((error: Error) => {
      throw new HttpError(400, error.message);
    });

    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(skills)
        .values({
          name: installed.name,
          version: installed.version,
          description: installed.description,
          sourcePath: installed.sourcePath,
          checksum: installed.checksum,
          manifest: installed.manifest,
          sourceUrl: current.sourceUrl,
          sourceRef: current.sourceRef,
        })
        .returning();
      if (!created) throw new HttpError(500, 'Skill insert returned no row.');
      const linked = await tx
        .select({ agentId: agentSkills.agentId })
        .from(agentSkills)
        .where(eq(agentSkills.skillId, current.id));
      if (linked.length) {
        await tx
          .insert(agentSkills)
          .values(linked.map((l) => ({ agentId: l.agentId, skillId: created.id })))
          .onConflictDoNothing();
        await tx.delete(agentSkills).where(eq(agentSkills.skillId, current.id));
      }
      return { skill: created, migratedAgents: linked.length };
    });

    return {
      skill: result.skill,
      previousVersion: current.version,
      migratedAgents: result.migratedAgents,
    };
  });

  /** Installs or upgrades a bundled starter skill from examples/skills/ and migrates agents. */
  app.post('/api/skills/upgrade-bundled', async (request) => {
    const { name } = parse(UpgradeBundled, request.body);
    const folder = join(BUNDLED_SKILLS_DIR, name);
    const info = await stat(folder).catch(() => null);
    if (!info?.isDirectory()) throw notFound(`Bundled skill "${name}"`);
    const existing = await db.select().from(skills).where(eq(skills.name, name));
    const installed = await installSkill(folder, config.GANTRIX_SKILLS_DIR).catch(
      (error: Error) => {
        throw new HttpError(400, error.message);
      },
    );
    const outcome = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(skills)
        .values({
          name: installed.name,
          version: installed.version,
          description: installed.description,
          sourcePath: installed.sourcePath,
          checksum: installed.checksum,
          manifest: installed.manifest,
        })
        .returning();
      if (!created) throw new HttpError(500, 'Skill insert returned no row.');
      let migrated = 0;
      for (const old of existing) {
        const linked = await tx
          .select({ agentId: agentSkills.agentId })
          .from(agentSkills)
          .where(eq(agentSkills.skillId, old.id));
        if (linked.length) {
          await tx
            .insert(agentSkills)
            .values(linked.map((l) => ({ agentId: l.agentId, skillId: created.id })))
            .onConflictDoNothing();
          await tx.delete(agentSkills).where(eq(agentSkills.skillId, old.id));
          migrated += linked.length;
        }
      }
      return { skill: created, migratedAgents: migrated };
    });
    return outcome;
  });

  /** Drafts a skill with AI (or structured fallback if the local model is offline). */
  app.post('/api/skills/draft', async (request) => {
    const { prompt } = parse(DraftSkill, request.body);
    try {
      const spec = await resolveModelSpec(db, null);
      const model = createChatModel(spec, 'planner', modelDefaults(config), 0);
      const res = await model.invoke(
        [
          new SystemMessage(
            [
              'Draft a concise, practical Gantrix SKILL.md specification as raw JSON only (no markdown fences).',
              `Allowed built-in tools: ${BUILTIN_TOOL_NAMES.join(', ')}.`,
              'Return JSON with keys: {"name":"lowercase-slug","description":"one sentence","tools":["..."],"instructions":"concise markdown workflow"}.',
            ].join('\n'),
          ),
          new HumanMessage(prompt),
        ],
        { signal: AbortSignal.timeout(45_000) },
      );
      const raw = typeof res.content === 'string' ? res.content : '';
      const jsonMatch = /\{[\s\S]*\}/.exec(raw.replace(/<think>[\s\S]*?<\/think>/g, ''));
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          name?: string;
          description?: string;
          tools?: string[];
          instructions?: string;
        };
        const fb = fallbackSkillDraft(prompt);
        return {
          name:
            typeof parsed.name === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(parsed.name)
              ? parsed.name
              : fb.name,
          description:
            typeof parsed.description === 'string' && parsed.description.trim()
              ? parsed.description.trim()
              : fb.description,
          tools: Array.isArray(parsed.tools)
            ? parsed.tools.filter((t): t is string => BUILTIN_TOOL_NAMES.includes(t))
            : fb.tools,
          instructions:
            typeof parsed.instructions === 'string' && parsed.instructions.trim()
              ? parsed.instructions.trim()
              : fb.instructions,
        };
      }
    } catch {
      // fall back cleanly when local/default model isn't reachable
    }
    return fallbackSkillDraft(prompt);
  });

  /** Dry-run sandbox to test skill instructions + token budget before assigning to agents. */
  app.post('/api/skills/test', async (request) => {
    const body = parse(TestSkillBody, request.body);
    const started = Date.now();
    const systemText = [
      body.description ? `Skill summary: ${body.description}` : '',
      body.instructions,
      'You are in a Skill Studio dry-run test (no tools will execute). Respond concisely showing how you would apply this skill.',
    ]
      .filter(Boolean)
      .join('\n\n');
    const estimatedPromptTokens = estimateTokens(`${systemText}\n${body.prompt}`);
    const spec = await resolveModelSpec(
      db,
      body.connectionId || body.model
        ? {
            connectionId: body.connectionId ?? null,
            model: body.model ?? null,
            modelBaseUrl: null,
          }
        : null,
    ).catch((err: Error) => {
      throw new HttpError(400, err.message);
    });
    if (spec.provider === 'claude-code' || spec.provider === 'codex') {
      throw new HttpError(
        400,
        'Skill sandbox requires a chat model (Ollama, Gemini, OpenAI, or Anthropic).',
      );
    }
    try {
      const model = createChatModel(spec, 'worker', modelDefaults(config), 0);
      const reply = await model.invoke(
        [new SystemMessage(systemText), new HumanMessage(body.prompt)],
        { signal: AbortSignal.timeout(60_000) },
      );
      const text =
        typeof reply.content === 'string'
          ? reply.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
          : JSON.stringify(reply.content);
      return {
        reply: text || '(empty response)',
        estimatedPromptTokens,
        model: spec.model ?? DEFAULT_MODEL,
        ms: Date.now() - started,
      };
    } catch (error) {
      throw new HttpError(
        502,
        `Skill test failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });

  app.post('/api/skills/lookup', async (request) => {
    const { url } = parse(LookupSkill, request.body);
    try {
      return await lookupSkill(store, url, (await fetcher()).fetch);
    } catch (error) {
      if (error instanceof SkillSourceError) throw new HttpError(400, error.message);
      request.log.warn({ err: error }, 'skill lookup failed');
      throw new HttpError(
        502,
        `Couldn't fetch that: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`,
      );
    }
  });

  app.get('/api/skills/search', async (request) => {
    const { q, sources } = parse(SearchQuery, request.query);
    const { fetch, authorization, connection } = await fetcher();
    return searcher.search(fetch, { q, sources, githubToken: Boolean(authorization), connection });
  });

  app.post('/api/skills/install-online', async (request, reply) => {
    const { previewId, checksum } = parse(InstallOnline, request.body);
    await store.sweep();
    const held = store.take(previewId);
    if (!held) {
      throw new HttpError(404, 'That review has expired. Look the skill up again.');
    }
    try {
      if (checksum !== held.preview.checksum || (await checksumDir(held.dir)) !== checksum) {
        throw new HttpError(409, 'The files changed since you reviewed them. Look it up again.');
      }
      const installed = await installSkill(held.dir, config.GANTRIX_SKILLS_DIR).catch(
        (error: Error) => {
          throw new HttpError(400, error.message);
        },
      );
      const [row] = await db
        .insert(skills)
        .values({
          name: installed.name,
          version: installed.version,
          description: installed.description,
          sourcePath: installed.sourcePath,
          checksum: installed.checksum,
          manifest: installed.manifest,
          sourceUrl: held.preview.sourceUrl,
          sourceRef: held.preview.commit,
        })
        .returning();
      return reply.code(201).send(row);
    } finally {
      await rm(held.dir, { recursive: true, force: true });
    }
  });

  app.post('/api/skills', async (request, reply) => {
    const { path } = parse(InstallSkill, request.body);
    const info = await stat(path).catch(() => null);
    if (!info?.isDirectory()) throw new HttpError(400, `${path} is not a folder.`);
    const installed = await installSkill(path, config.GANTRIX_SKILLS_DIR).catch((error: Error) => {
      throw new HttpError(400, error.message);
    });
    const [row] = await db
      .insert(skills)
      .values({
        name: installed.name,
        version: installed.version,
        description: installed.description,
        sourcePath: installed.sourcePath,
        checksum: installed.checksum,
        manifest: installed.manifest,
      })
      .returning();
    return reply.code(201).send(row);
  });

  app.delete('/api/skills/:id', async (request, reply) => {
    const { id } = parse(IdParams, request.params);
    const skill = await db.query.skills.findFirst({ where: eq(skills.id, id) });
    if (!skill) throw notFound('Skill');
    const inUse = await db.$count(agentSkills, eq(agentSkills.skillId, id));
    if (inUse)
      throw new HttpError(409, `Skill is used by ${inUse} agent(s); remove it from them first.`);
    await db.delete(skills).where(eq(skills.id, id));
    const root = resolve(config.GANTRIX_SKILLS_DIR) + sep;
    if (resolve(skill.sourcePath).startsWith(root)) {
      await rm(skill.sourcePath, { recursive: true, force: true });
    }
    return reply.code(204).send();
  });
}
