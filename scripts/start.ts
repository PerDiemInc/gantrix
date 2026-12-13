// `npm start`: brings up everything needed to run Gantrix with Ollama agents.
// Creates .env if missing, starts Postgres + Valkey (and Docker Ollama when in docker mode),
// applies migrations, checks Ollama and the default model, then runs the API, worker and
// dashboard together. Ctrl+C stops all three.
//
// Flags:
//   --ollama=docker  (or --docker)  Run Ollama isolated in Docker (default, 127.0.0.1:11436)
//   --ollama=local   (or --local)   Run native Ollama on this machine (e.g. Mac GPU, 127.0.0.1:11434)
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  DEFAULT_MODEL,
  DEFAULT_OLLAMA_MODE,
  defaultUrlForOllamaMode,
  inferOllamaMode,
  OLLAMA_DOCKER_URL,
  type OllamaMode,
} from '@gantrix/shared';
import pg from 'pg';

const root = new URL('../', import.meta.url).pathname;
const envFile = `${root}.env`;

function parseModeFlag(argv: string[]): 'docker' | 'local' | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--docker' || arg === '--ollama=docker') return 'docker';
    if (arg === '--local' || arg === '--ollama=local') return 'local';
    if (arg === '--ollama') {
      const next = argv[i + 1];
      if (next === 'docker' || next === 'local') return next;
      console.error(
        `Invalid --ollama value "${next ?? ''}". Use --ollama=docker or --ollama=local.`,
      );
      process.exit(1);
    }
    if (arg?.startsWith('--ollama=')) {
      console.error(`Invalid flag "${arg}". Use --ollama=docker or --ollama=local.`);
      process.exit(1);
    }
  }
  return null;
}

const requestedMode = parseModeFlag(process.argv.slice(2));

function run(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n"${cmd} ${args.join(' ')}" failed.`);
    process.exit(r.status ?? 1);
  }
}

if (!existsSync(envFile)) run('npm', ['run', 'setup']);
process.loadEnvFile(envFile);

console.log('\n→ Starting Postgres and Valkey (Docker)…');
run('npm', ['run', 'infra:up']);

console.log('\n→ Applying migrations…');
run('npm', ['run', 'db:migrate']);

// The default model and Ollama's mode/address are settings saved in the database (Agents → Default
// model, Settings → Ollama), not environment variables. Passing --ollama=docker or --ollama=local
// saves and activates that mode before the API and worker start.
const saved = await (async () => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const fallback: {
    model: string;
    onConnection: boolean;
    mode: OllamaMode;
    ollama: string;
  } = {
    model: DEFAULT_MODEL,
    onConnection: false,
    mode: DEFAULT_OLLAMA_MODE,
    ollama: OLLAMA_DOCKER_URL,
  };
  try {
    await db.connect();
    if (requestedMode) {
      const targetUrl = defaultUrlForOllamaMode(requestedMode);
      await db.query(
        `insert into app_settings (key, value, updated_at)
         values ('ollama', $1::jsonb, now())
         on conflict (key) do update set value = excluded.value, updated_at = now()`,
        [JSON.stringify({ mode: requestedMode, baseUrl: targetUrl })],
      );
    }
    const r = await db.query(
      "select key, value from app_settings where key in ('default_model', 'ollama')",
    );
    const row = (key: string) => r.rows.find((x: { key: string }) => x.key === key)?.value;
    const o = row('ollama');
    const savedUrl = typeof o?.baseUrl === 'string' && o.baseUrl.trim() ? o.baseUrl.trim() : null;
    const savedMode =
      o?.mode === 'docker' || o?.mode === 'local' || o?.mode === 'custom'
        ? (o.mode as OllamaMode)
        : null;
    const mode: OllamaMode = savedMode ?? (savedUrl ? inferOllamaMode(savedUrl) : fallback.mode);
    const ollama = (savedUrl ?? defaultUrlForOllamaMode(mode)).replace(/\/+$/, '');
    return {
      model: row('default_model')?.model || fallback.model,
      onConnection: Boolean(row('default_model')?.connectionId),
      mode,
      ollama,
    };
  } catch {
    return requestedMode
      ? { ...fallback, mode: requestedMode, ollama: defaultUrlForOllamaMode(requestedMode) }
      : fallback;
  } finally {
    await db.end().catch(() => {});
  }
})();

const model = saved.model;
const ollama = saved.ollama;
const modeLabel =
  saved.mode === 'docker'
    ? 'Docker (isolated)'
    : saved.mode === 'local'
      ? 'Local (native on this machine)'
      : 'Custom';

if (saved.mode === 'docker') {
  console.log('\n→ Starting Ollama in Docker (isolated)…');
  run('npm', ['run', 'ollama:up']);
}

try {
  const res = await fetch(`${ollama}/api/tags`, { signal: AbortSignal.timeout(3000) });
  const { models = [] } = (await res.json()) as { models?: { name: string }[] };
  const have = models.some((m) => m.name === model || m.name === `${model}:latest`);
  if (saved.onConnection) {
    console.log(
      `\n✔ Ollama (${modeLabel}) is up at ${ollama}. The default model runs on a saved connection.`,
    );
  } else if (!have) {
    const pullCmd =
      saved.mode === 'docker'
        ? `docker compose --profile ollama-docker exec ollama ollama pull ${model}`
        : `ollama pull ${model}`;
    console.warn(`\n⚠ Model "${model}" is not pulled in ${modeLabel} Ollama. Run: ${pullCmd}`);
  } else {
    console.log(`\n✔ Ollama (${modeLabel}) is up at ${ollama} and has ${model}.`);
  }
} catch {
  const hint =
    saved.mode === 'docker'
      ? 'Make sure Docker is running and try "npm run ollama:up".'
      : 'Start it with "ollama serve" (or open the Ollama app), or switch to Docker mode with "npm run start:docker".';
  console.warn(`\n⚠ Ollama (${modeLabel}) is not reachable at ${ollama}. ${hint}`);
}

const services = [
  { name: 'api', script: 'dev:api' },
  { name: 'worker', script: 'dev:worker' },
  { name: 'web', script: 'dev:web' },
];

const children: ChildProcess[] = [];
let stopping = false;

function stopAll(code = 0): void {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500).unref();
}

for (const { name, script } of services) {
  const child = spawn('npm', ['run', script], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  const prefix = `[${name}] `;
  const pipe = (stream: NodeJS.ReadableStream, out: NodeJS.WriteStream) => {
    let buf = '';
    stream.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const l of lines) out.write(`${prefix}${l}\n`);
    });
  };
  if (child.stdout) pipe(child.stdout, process.stdout);
  if (child.stderr) pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`\n${prefix}exited with code ${code}; stopping the rest.`);
      stopAll(code ?? 1);
    }
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

console.log(
  '\n→ Dashboard: http://127.0.0.1:4701  (token: npm run token)  ·  API: http://127.0.0.1:4700\n',
);
