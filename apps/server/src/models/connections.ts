import {
  type ConnectionDto,
  DEFAULT_MODEL,
  isServiceProvider,
  type ModelProvider,
} from '@gantrix/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { type agents, connections, type tasks } from '../db/schema.ts';
import { loadDefaultModel } from '../settings.ts';
import { DEFAULT_URLS, type ModelSpec } from './provider.ts';

type Connection = typeof connections.$inferSelect;
type Agent = typeof agents.$inferSelect;
type Task = typeof tasks.$inferSelect;

const ENV_REF = /^env:([A-Za-z_][A-Za-z0-9_]*)$/;

/** "env:NAME" → that variable from the worker's environment; anything else as saved. */
export function resolveHeaders(
  headers: Record<string, string>,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => {
      // "Bearer env:NAME" is allowed too, so the prefix can stay in the saved value.
      const parts = /^(\S+\s+)?(env:\S+)$/.exec(value.trim());
      const ref = parts?.[2] ? ENV_REF.exec(parts[2]) : null;
      if (!ref?.[1]) return [name, value];
      const resolved = env[ref[1]];
      if (!resolved) {
        throw new Error(
          `Header ${name} reads ${ref[1]}, which isn't set in the worker's environment (add it to .env and restart the worker).`,
        );
      }
      return [name, `${parts?.[1] ?? ''}${resolved}`];
    }),
  );
}

/** What the API may show: env references as they are, saved values hidden. */
export function maskHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => {
      const parts = /^(\S+\s+)?(env:[A-Za-z_][A-Za-z0-9_]*)$/.exec(value.trim());
      return [name, parts?.[2] ? `${parts[1] ?? ''}${parts[2]}` : 'hidden'];
    }),
  );
}

/** A connection to a model, as opposed to a GitHub or Slack one. */
export const isModelConnection = (c: Connection): c is Connection & { provider: ModelProvider } =>
  !isServiceProvider(c.provider);

export const SERVICE_URLS = { github: 'https://api.github.com', slack: 'https://slack.com/api' };

export function effectiveUrl(c: Pick<Connection, 'provider' | 'baseUrl'>, ollamaUrl: string) {
  if (c.baseUrl) return c.baseUrl;
  if (c.provider === 'github' || c.provider === 'slack') return SERVICE_URLS[c.provider];
  if (c.provider === 'claude-code') return 'claude';
  if (c.provider === 'codex') return 'codex';
  if (c.provider === 'http') return c.baseUrl ?? '';
  return c.provider === 'ollama' ? ollamaUrl : DEFAULT_URLS[c.provider];
}

/** Loopback and private addresses stay on this machine or network. */
export function isLocalUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === 'host.docker.internal'
  );
}

export function toConnectionDto(c: Connection, ollamaUrl: string): ConnectionDto {
  const url = effectiveUrl(c, ollamaUrl);
  // Claude Code runs here but sends the prompts to Anthropic.
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    baseUrl: c.baseUrl,
    effectiveUrl: url,
    headers: maskHeaders(c.headers),
    // GitHub and Slack are always cloud services.
    isLocal:
      c.provider !== 'claude-code' &&
      c.provider !== 'codex' &&
      !isServiceProvider(c.provider) &&
      isLocalUrl(url),
    request: c.request ?? null,
    settings: c.settings,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export const connectionSpec = (
  c: Connection & { provider: ModelProvider },
  model: string | null,
): ModelSpec => ({
  model,
  baseUrl: c.baseUrl,
  provider: c.provider,
  headers: resolveHeaders(c.headers),
  request: c.request,
});

/** OpenAI, Anthropic and Gemini have no default for Gantrix to fall back on. */
export const needsModel = (provider: string) =>
  provider === 'openai' || provider === 'anthropic' || provider === 'gemini';

type ProjectModels = Pick<Task, 'agentModels' | 'offloadConnectionId'>;
type AgentModel = Pick<Agent, 'id' | 'model' | 'modelBaseUrl' | 'connectionId'>;

/** The model settings an agent uses on this project: its own choice, offload, or its usual. */
export function agentForProject<A extends AgentModel>(task: ProjectModels, agent: A): A {
  const choice =
    task.agentModels?.[agent.id] ??
    (task.offloadConnectionId ? { connectionId: task.offloadConnectionId, model: null } : null);
  return choice
    ? { ...agent, connectionId: choice.connectionId, model: choice.model, modelBaseUrl: null }
    : agent;
}

/**
 * The model an agent's steps use. Without an agent (the planner and judges), or when the agent
 * has no model of its own, it is the default model chosen on the Agents page (saved in the
 * database): a saved connection and a model, or the built-in model on the local Ollama.
 */
export async function resolveModelSpec(
  db: Db,
  agent: Pick<Agent, 'model' | 'modelBaseUrl' | 'connectionId'> | null,
): Promise<ModelSpec> {
  const def = await loadDefaultModel(db);
  // The name to use on an Ollama server when nothing more specific is chosen.
  const fallback = def.model ?? DEFAULT_MODEL;
  if (agent?.connectionId) {
    const c = await db.query.connections.findFirst({
      where: eq(connections.id, agent.connectionId),
    });
    if (!c) throw new Error("The agent's connection was deleted.");
    if (!isModelConnection(c)) throw new Error(`Connection "${c.name}" is not a model connection.`);
    const isDefault = c.id === def.connectionId;
    // The default model names a model on the default connection, not on this one.
    if (needsModel(c.provider) && !agent.model && !isDefault) {
      throw new Error(`Connection "${c.name}" needs a model: choose one for this agent.`);
    }
    return connectionSpec(
      c,
      agent.model ?? (c.provider === 'ollama' ? fallback : isDefault ? def.model : null),
    );
  }
  if (agent?.model || agent?.modelBaseUrl) {
    return { model: agent.model ?? fallback, baseUrl: agent.modelBaseUrl };
  }
  if (def.connectionId) {
    const c = await db.query.connections.findFirst({ where: eq(connections.id, def.connectionId) });
    // A connection that is gone can't be the default any more: use the built-in model.
    if (!c) return { model: DEFAULT_MODEL, baseUrl: null };
    if (!isModelConnection(c))
      throw new Error(`The default model's connection "${c.name}" is not a model connection.`);
    if (c.provider === 'claude-code' || c.provider === 'codex' || c.provider === 'http') {
      throw new Error(
        `The default model can't be on "${c.name}" (${c.provider}): the planner and judges need an Ollama, OpenAI, Anthropic or Gemini model. Choose another on the Agents page.`,
      );
    }
    return connectionSpec(c, def.model);
  }
  return { model: fallback, baseUrl: null };
}
