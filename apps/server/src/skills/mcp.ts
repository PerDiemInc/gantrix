import { createHash } from 'node:crypto';
import type { McpServerConfig } from '@gantrix/shared';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { MultiServerMCPClient } from '@langchain/mcp-adapters';

const DEFAULT_TOOL_TIMEOUT_S = 120;
const IDLE_TTL_MS = 3 * 60_000;

export interface McpSession {
  tools: StructuredToolInterface[];
  close(): Promise<void>;
}

interface PooledEntry {
  client: MultiServerMCPClient;
  tools: StructuredToolInterface[];
  timer: ReturnType<typeof setTimeout>;
}

const idlePool = new Map<string, PooledEntry[]>();

export function mcpPoolKey(servers: Record<string, McpServerConfig>, workspace: string): string {
  const normalized = Object.keys(servers)
    .sort()
    .map((k) => [k, servers[k]]);
  return createHash('sha256').update(JSON.stringify({ workspace, normalized })).digest('hex');
}

function returnToPool(key: string, client: MultiServerMCPClient, tools: StructuredToolInterface[]) {
  const list = idlePool.get(key) ?? [];
  const entry: PooledEntry = {
    client,
    tools,
    timer: setTimeout(() => {
      const cur = idlePool.get(key);
      if (cur) {
        const idx = cur.indexOf(entry);
        if (idx >= 0) cur.splice(idx, 1);
        if (!cur.length) idlePool.delete(key);
      }
      void client.close().catch(() => {});
    }, IDLE_TTL_MS),
  };
  entry.timer.unref();
  list.push(entry);
  idlePool.set(key, list);
}

/** Gracefully shuts down all warm idle MCP processes (called on worker exit). */
export async function closeAllMcpPools(): Promise<void> {
  const closing: Promise<void>[] = [];
  for (const entries of idlePool.values()) {
    for (const entry of entries) {
      clearTimeout(entry.timer);
      closing.push(entry.client.close().catch(() => {}));
    }
  }
  idlePool.clear();
  await Promise.all(closing);
}

/**
 * Reuses a warm MCP session for the same (workspace, server config) if one is idle in the pool,
 * avoiding repeated stdio process cold starts across consecutive steps and retries.
 */
export async function openMcpTools(
  servers: Record<string, McpServerConfig>,
  workspace: string,
): Promise<McpSession> {
  if (Object.keys(servers).length === 0) return { tools: [], close: async () => {} };
  const key = mcpPoolKey(servers, workspace);
  const available = idlePool.get(key);
  const reused = available?.pop();
  if (available && !available.length) idlePool.delete(key);
  if (reused) {
    clearTimeout(reused.timer);
    let released = false;
    return {
      tools: reused.tools,
      close: async () => {
        if (released) return;
        released = true;
        returnToPool(key, reused.client, reused.tools);
      },
    };
  }

  const client = new MultiServerMCPClient({
    mcpServers: Object.fromEntries(
      Object.entries(servers).map(([name, s]) => [
        name,
        {
          transport: 'stdio' as const,
          command: s.command,
          args: s.args,
          cwd: workspace,
          // Only what the skill declares, never the Gantrix server's own secrets.
          env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...s.env },
          defaultToolTimeout: (s.timeoutSeconds ?? DEFAULT_TOOL_TIMEOUT_S) * 1000,
        },
      ]),
    ),
    prefixToolNameWithServerName: true,
    onConnectionError: 'throw',
    defaultToolTimeout: DEFAULT_TOOL_TIMEOUT_S * 1000,
  });
  try {
    const tools = await client.getTools();
    let released = false;
    return {
      tools,
      close: async () => {
        if (released) return;
        released = true;
        returnToPool(key, client, tools);
      },
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}
