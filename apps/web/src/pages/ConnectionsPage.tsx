import {
  type ConnectionDto,
  type ConnectionProvider,
  DEFAULT_HTTP_REQUEST,
  HTTP_METHODS,
  type HttpMethod,
  isServiceProvider,
  type LocalAgentDto,
  type ServiceProvider,
} from '@gantrix/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { ModelSelect, providerBadge, useModelSources } from '../components/ModelPicker.tsx';

interface ProviderPreset {
  id: string;
  provider: ConnectionProvider;
  label: string;
  subtitle: string;
  defaultName: string;
  url: string;
  group: 'local' | 'cloud';
  keyHeader?: string;
  keyPrefix?: string;
  keyPlaceholder?: string;
  envHint?: string;
  sampleModel?: string;
}

const MODEL_PRESETS: ProviderPreset[] = [
  {
    id: 'ollama',
    provider: 'ollama',
    label: 'Ollama',
    subtitle: 'Local models on your GPU (qwen3, llama3, deepseek)',
    defaultName: 'ollama-local',
    url: 'http://127.0.0.1:11434',
    group: 'local',
    sampleModel: 'qwen3:8b',
  },
  {
    id: 'lmstudio',
    provider: 'openai',
    label: 'LM Studio / Local OpenAI',
    subtitle: 'OpenAI-compatible local server (vLLM, LM Studio, llama.cpp)',
    defaultName: 'lm-studio',
    url: 'http://127.0.0.1:1234/v1',
    group: 'local',
    keyHeader: 'Authorization',
    keyPrefix: 'Bearer ',
    keyPlaceholder: 'Optional API key (leave blank for local)',
  },
  {
    id: 'claude-code',
    provider: 'claude-code',
    label: 'Claude Code CLI',
    subtitle: 'Uses your local `claude` login for coding tasks',
    defaultName: 'claude-local',
    url: 'claude',
    group: 'local',
    sampleModel: 'sonnet',
  },
  {
    id: 'codex',
    provider: 'codex',
    label: 'ChatGPT Codex CLI',
    subtitle: 'Uses your local `codex` login for coding tasks',
    defaultName: 'chatgpt-local',
    url: 'codex',
    group: 'local',
    sampleModel: 'default',
  },
  {
    id: 'gemini',
    provider: 'gemini',
    label: 'Google Gemini',
    subtitle: 'Gemini 2.5 Pro, Flash & Flash-Lite via Gemini API',
    defaultName: 'google-gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    group: 'cloud',
    keyHeader: 'Authorization',
    keyPrefix: 'Bearer ',
    keyPlaceholder: 'AIza… or env:GEMINI_API_KEY',
    envHint: 'GEMINI_API_KEY',
    sampleModel: 'gemini-2.5-flash',
  },
  {
    id: 'openai',
    provider: 'openai',
    label: 'OpenAI / ChatGPT',
    subtitle: 'GPT-5, o3, GPT-4.1 via OpenAI API',
    defaultName: 'openai-chatgpt',
    url: 'https://api.openai.com/v1',
    group: 'cloud',
    keyHeader: 'Authorization',
    keyPrefix: 'Bearer ',
    keyPlaceholder: 'sk-… or env:OPENAI_API_KEY',
    envHint: 'OPENAI_API_KEY',
    sampleModel: 'gpt-4.1',
  },
  {
    id: 'anthropic',
    provider: 'anthropic',
    label: 'Anthropic / Claude',
    subtitle: 'Claude Sonnet, Opus & Haiku via Anthropic API',
    defaultName: 'anthropic-claude',
    url: 'https://api.anthropic.com',
    group: 'cloud',
    keyHeader: 'x-api-key',
    keyPlaceholder: 'sk-ant-… or env:ANTHROPIC_API_KEY',
    envHint: 'ANTHROPIC_API_KEY',
    sampleModel: 'claude-sonnet-4-5',
  },
  {
    id: 'http',
    provider: 'http',
    label: 'Custom HTTP Endpoint',
    subtitle: 'Any REST API using JSON body & reply templates',
    defaultName: 'custom-http',
    url: 'https://your-server/v1/generate',
    group: 'cloud',
  },
];

const PROVIDERS: { value: ConnectionProvider; label: string; url: string }[] = [
  { value: 'ollama', label: 'Ollama (Local)', url: 'http://127.0.0.1:11434' },
  {
    value: 'gemini',
    label: 'Google Gemini API',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  { value: 'openai', label: 'OpenAI / ChatGPT (or compatible)', url: 'https://api.openai.com/v1' },
  { value: 'anthropic', label: 'Anthropic / Claude', url: 'https://api.anthropic.com' },
  { value: 'claude-code', label: 'Claude Code CLI (claude -p)', url: 'claude' },
  { value: 'codex', label: 'ChatGPT Codex CLI (codex exec)', url: 'codex' },
  { value: 'http', label: 'Custom HTTP server', url: 'https://your-server/v1/generate' },
  { value: 'github', label: 'GitHub (token)', url: 'https://api.github.com' },
  { value: 'slack', label: 'Slack (existing app)', url: 'https://slack.com/api' },
];

const SERVICE_FIELDS: Record<
  ServiceProvider,
  {
    secrets: {
      header: string;
      label: string;
      prefix?: string;
      placeholder: string;
      required: boolean;
    }[];
    settings: { key: string; label: string; placeholder: string }[];
    help: string;
  }
> = {
  github: {
    secrets: [
      {
        header: 'Authorization',
        label: 'Token',
        prefix: 'Bearer ',
        placeholder: 'ghp_… or env:GITHUB_TOKEN',
        required: true,
      },
    ],
    settings: [
      { key: 'org', label: 'Organization', placeholder: 'PerDiemInc' },
      { key: 'repos', label: 'Repositories (comma-separated)', placeholder: 'api, dashboard' },
    ],
    help: 'A fine-grained token with Pull requests: Read. Set an organization, repositories, or both.',
  },
  slack: {
    secrets: [
      {
        header: 'Bot-Token',
        label: 'Bot token',
        placeholder: 'xoxb-… or env:SLACK_BOT_TOKEN',
        required: true,
      },
      {
        header: 'App-Token',
        label: 'App-level token (optional, for replies in threads)',
        placeholder: 'xapp-… or env:SLACK_APP_TOKEN',
        required: false,
      },
    ],
    settings: [
      { key: 'channel', label: 'Channel ID', placeholder: 'C0123456789' },
      {
        key: 'allowedUsers',
        label: 'Allowed Slack user IDs (comma-separated)',
        placeholder: 'U01ABC…',
      },
    ],
    help: 'Use the bot token of the Slack app you already installed. Invite the bot to the channel.',
  },
};
const CONTENT_TYPES = ['application/json', 'text/plain', 'application/x-www-form-urlencoded'];

interface HeaderRow {
  key: number;
  name: string;
  value: string;
  keep: boolean;
}

interface Form {
  name: string;
  provider: ConnectionProvider;
  baseUrl: string;
  apiKey: string;
  apiKeyKeep: boolean;
  headers: HeaderRow[];
  settings: Record<string, string>;
  method: HttpMethod;
  contentType: string;
  bodyTemplate: string;
  replyPath: string;
}

let nextKey = 1;
const row = (name = '', value = '', keep = false): HeaderRow => ({
  key: nextKey++,
  name,
  value,
  keep,
});

const emptyForm = (provider: ConnectionProvider = 'gemini'): Form => ({
  name: '',
  provider,
  baseUrl: '',
  apiKey: '',
  apiKeyKeep: false,
  headers: [],
  settings: {},
  method: DEFAULT_HTTP_REQUEST.method,
  contentType: DEFAULT_HTTP_REQUEST.contentType,
  bodyTemplate: DEFAULT_HTTP_REQUEST.bodyTemplate,
  replyPath: DEFAULT_HTTP_REQUEST.replyPath,
});

function authHeaderFor(provider: ConnectionProvider): { header: string; prefix: string } | null {
  if (provider === 'openai' || provider === 'gemini') {
    return { header: 'Authorization', prefix: 'Bearer ' };
  }
  if (provider === 'anthropic') return { header: 'x-api-key', prefix: '' };
  return null;
}

function formFrom(c: ConnectionDto): Form {
  const auth = authHeaderFor(c.provider);
  let apiKey = '';
  let apiKeyKeep = false;
  const remaining: HeaderRow[] = [];
  for (const [k, v] of Object.entries(c.headers)) {
    if (auth && k.toLowerCase() === auth.header.toLowerCase()) {
      if (v === 'hidden') apiKeyKeep = true;
      else apiKey = auth.prefix ? v.replace(new RegExp(`^${auth.prefix}`, 'i'), '') : v;
    } else {
      remaining.push(v === 'hidden' ? row(k, '', true) : row(k, v, false));
    }
  }
  return {
    name: c.name,
    provider: c.provider,
    baseUrl: c.baseUrl ?? '',
    apiKey,
    apiKeyKeep,
    settings: c.settings,
    headers: remaining,
    method: c.request?.method ?? DEFAULT_HTTP_REQUEST.method,
    contentType: c.request?.contentType ?? DEFAULT_HTTP_REQUEST.contentType,
    bodyTemplate: c.request?.bodyTemplate ?? DEFAULT_HTTP_REQUEST.bodyTemplate,
    replyPath: c.request?.replyPath ?? '',
  };
}

function HeaderRows({
  rows,
  onChange,
}: {
  rows: HeaderRow[];
  onChange: (rows: HeaderRow[]) => void;
}) {
  const set = (key: number, patch: Partial<HeaderRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <fieldset className="header-rows">
      <legend>Extra headers</legend>
      {rows.map((r, i) => (
        <div key={r.key} className="header-row">
          <label className="sr-only" htmlFor={`h-name-${r.key}`}>
            Header {i + 1} name
          </label>
          <input
            id={`h-name-${r.key}`}
            value={r.name}
            onChange={(e) => set(r.key, { name: e.target.value })}
            placeholder="Authorization"
            spellCheck={false}
          />
          <label className="sr-only" htmlFor={`h-value-${r.key}`}>
            Header {i + 1} value
          </label>
          {r.keep ? (
            <div className="kept">
              <span className="muted small">saved value (hidden)</span>
              <button
                type="button"
                className="ghost small"
                onClick={() => set(r.key, { keep: false })}
              >
                Replace
              </button>
            </div>
          ) : (
            <input
              id={`h-value-${r.key}`}
              value={r.value}
              onChange={(e) => set(r.key, { value: e.target.value })}
              placeholder="Bearer env:MY_API_KEY"
              spellCheck={false}
              autoComplete="off"
            />
          )}
          <button
            type="button"
            className="ghost small danger"
            aria-label={`Remove header ${r.name || i + 1}`}
            onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
      <button type="button" className="ghost small" onClick={() => onChange([...rows, row()])}>
        <Icon name="plus" size={14} /> Add header
      </button>
      <span className="muted small">
        Write <code>env:NAME</code> to read from the worker's <code>.env</code>. Saved values are
        never shown again.
      </span>
    </fieldset>
  );
}

interface TestResult {
  ok: boolean;
  reply?: string;
  error?: string;
  ms: number;
  http?: {
    status: number;
    raw: string;
    reply: string;
    path: string | null;
    paths?: string[];
    request: { method: string; url: string; headers: Record<string, string>; body: string | null };
  };
}

function TestPanel({ c, onUsePath }: { c: ConnectionDto; onUsePath?: (path: string) => void }) {
  const { sources } = useModelSources();
  const offered = [
    ...new Set([
      ...(c.provider === 'codex' ? ['default'] : []),
      ...(sources?.find((s) => s.connectionId === c.id)?.models ?? []),
    ]),
  ];
  const [model, setModel] = useState(
    c.provider === 'claude-code'
      ? 'haiku'
      : c.provider === 'codex'
        ? 'default'
        : c.provider === 'gemini'
          ? 'gemini-2.5-flash'
          : '',
  );
  const [prompt, setPrompt] = useState('Reply with the single word: OK');
  const [result, setResult] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const service = isServiceProvider(c.provider);
  const run = async () => {
    setBusy(true);
    setResult(null);
    setResult(
      await api
        .post<TestResult>(`/api/connections/${c.id}/test`, {
          model,
          ...(c.provider === 'http' ? { prompt } : {}),
        })
        .catch((e: Error) => ({ ok: false, error: e.message, ms: 0 })),
    );
    setBusy(false);
  };
  return (
    <div className="test-panel">
      <div className="row-actions">
        {!service && (
          <ModelSelect
            models={offered}
            value={model}
            onChange={setModel}
            emptyLabel="Choose a model to test"
            placeholder="model to test"
            label="Model to test"
            typeOnly={c.provider === 'http'}
          />
        )}
        {c.provider === 'http' && (
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            aria-label="Test prompt"
          />
        )}
        <button
          type="button"
          className="ghost small"
          disabled={(!service && !model) || busy}
          onClick={() => void run()}
        >
          {busy ? 'Testing…' : 'Test'}
        </button>
      </div>
      {result && (
        <p className={result.ok ? 'ok-note small' : 'error small'} role="status">
          {result.ok
            ? service
              ? `OK · ${result.ms} ms · ${result.reply}`
              : `OK · ${result.ms} ms · "${result.reply}"`
            : `Failed: ${result.error}`}
        </p>
      )}
      {result?.http && (
        <details className="http-debug" open={!result.ok}>
          <summary>Request and response</summary>
          <pre className="output">
            {`${result.http.request.method} ${result.http.request.url}\n${Object.entries(
              result.http.request.headers,
            )
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n')}${result.http.request.body ? `\n\n${result.http.request.body}` : ''}`}
          </pre>
          <p className="muted small">
            Status {result.http.status}
            {result.http.path ? ` · reply read from ${result.http.path}` : ''}
          </p>
          <pre className="output">{result.http.raw}</pre>
          {result.http.paths && result.http.paths.length > 0 && (
            <div className="chips">
              <span className="muted small">Text in the response:</span>
              {result.http.paths.map((p) =>
                onUsePath ? (
                  <button key={p} type="button" className="chip" onClick={() => onUsePath(p)}>
                    {p}
                  </button>
                ) : (
                  <span key={p} className="chip mono">
                    {p}
                  </span>
                ),
              )}
            </div>
          )}
        </details>
      )}
    </div>
  );
}

export function ConnectionsPage() {
  const [tab, setTab] = useState<'models' | 'integrations'>('models');
  const [list, setList] = useState<ConnectionDto[]>([]);
  const [localAgents, setLocalAgents] = useState<LocalAgentDto[]>([]);
  const { sources, refresh: refreshCatalog } = useModelSources();
  const [form, setForm] = useState<Form>(() => emptyForm('gemini'));
  const [editing, setEditing] = useState<ConnectionDto | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const load = useCallback(() => {
    api
      .get<ConnectionDto[]>('/api/connections')
      .then(setList)
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    api
      .get<LocalAgentDto[]>('/api/local-agents')
      .then(setLocalAgents)
      .catch(() => {});
  }, [load]);

  const provider = PROVIDERS.find((p) => p.value === form.provider);
  const isHttp = form.provider === 'http';
  const auth = authHeaderFor(form.provider);
  const serviceForm = isServiceProvider(form.provider) ? SERVICE_FIELDS[form.provider] : null;

  const modelConnections = list.filter((c) => !isServiceProvider(c.provider));
  const serviceConnections = list.filter((c) => isServiceProvider(c.provider));
  const defaultOllama = sources?.find((s) => s.connectionId === null);

  const applyPreset = (preset: ProviderPreset) => {
    setTab('models');
    setEditing(null);
    setShowForm(true);
    setError('');
    setSaved('');
    setForm({
      ...emptyForm(preset.provider),
      name: preset.defaultName,
      baseUrl: preset.id === 'lmstudio' ? preset.url : '',
      apiKey: preset.envHint ? `env:${preset.envHint}` : '',
    });
    setTimeout(() => {
      document
        .getElementById('connection-form')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

  const edit = (c: ConnectionDto) => {
    setTab(isServiceProvider(c.provider) ? 'integrations' : 'models');
    setEditing(c);
    setShowForm(true);
    setForm(formFrom(c));
    setError('');
    setSaved('');
    setTimeout(() => {
      document
        .getElementById('connection-form')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  };

  const reset = () => {
    setEditing(null);
    setShowForm(false);
    setForm(emptyForm(tab === 'integrations' ? 'github' : 'gemini'));
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaved('');
    const headers: Record<string, string> = {};
    const service = isServiceProvider(form.provider) ? SERVICE_FIELDS[form.provider] : null;
    if (auth) {
      if (form.apiKeyKeep) {
        headers[auth.header] = 'hidden';
      } else if (form.apiKey.trim()) {
        const raw = form.apiKey.trim();
        headers[auth.header] =
          auth.prefix && !raw.toLowerCase().startsWith(auth.prefix.toLowerCase())
            ? `${auth.prefix}${raw}`
            : raw;
      }
    }
    for (const r of form.headers) {
      const field = service?.secrets.find((f) => f.header === r.name);
      if (field && !r.keep && !r.value.trim() && !field.required) continue;
      if (!r.name.trim()) continue;
      if (!r.keep && !r.value.trim()) {
        setError(`Header ${r.name} has no value. Remove it or fill it in.`);
        return;
      }
      const value = r.value.trim();
      const prefixed =
        field?.prefix && !value.toLowerCase().startsWith(field.prefix.toLowerCase())
          ? `${field.prefix}${value}`
          : value;
      headers[r.name.trim()] = r.keep ? 'hidden' : prefixed;
    }
    const body = {
      name: form.name,
      provider: form.provider,
      headers,
      baseUrl: form.provider === 'slack' ? null : form.baseUrl.trim() || null,
      ...(service
        ? {
            settings: Object.fromEntries(
              Object.entries(form.settings)
                .filter(([k, v]) => v.trim() && service.settings.some((f) => f.key === k))
                .map(([k, v]) => [k, v.trim()]),
            ),
          }
        : {}),
      ...(isHttp
        ? {
            request: {
              method: form.method,
              contentType: form.contentType,
              bodyTemplate: form.bodyTemplate,
              replyPath: form.replyPath.trim(),
            },
          }
        : {}),
    };
    try {
      if (editing) {
        await api.patch(`/api/connections/${editing.id}`, body);
        setSaved(`Saved ${form.name}.`);
        setEditing(null);
        setShowForm(false);
      } else {
        await api.post('/api/connections', body);
        setSaved(`Connected ${form.name}.`);
        setForm(emptyForm(form.provider));
        setShowForm(false);
      }
      load();
      void refreshCatalog();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (c: ConnectionDto) => {
    if (!confirm(`Remove connection "${c.name}"?`)) return;
    try {
      await api.del(`/api/connections/${c.id}`);
      if (editing?.id === c.id) reset();
      load();
      void refreshCatalog();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm({ ...form, [key]: value });
  const pickProvider = (value: ConnectionProvider) => {
    if (!isServiceProvider(value)) {
      return setForm({ ...form, provider: value, apiKey: '', apiKeyKeep: false });
    }
    setForm({
      ...form,
      provider: value,
      baseUrl: '',
      apiKey: '',
      apiKeyKeep: false,
      settings: {},
      headers: SERVICE_FIELDS[value].secrets.map((f) => row(f.header, f.prefix ?? '')),
    });
  };

  const shownList = tab === 'models' ? modelConnections : serviceConnections;

  return (
    <div className="stack apple-page">
      <header className="page-head">
        <div>
          <h1>Models & Providers</h1>
          <p className="muted">
            Connect local Ollama or LM Studio models alongside remote Google Gemini, ChatGPT
            (OpenAI), and Claude (Anthropic). Assign any mix across your agent team.
          </p>
        </div>
        <div className="segmented" role="tablist" aria-label="Connection categories">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'models'}
            className={tab === 'models' ? 'active' : ''}
            onClick={() => {
              setTab('models');
              if (!editing && isServiceProvider(form.provider)) pickProvider('gemini');
            }}
          >
            <Icon name="cpu" size={14} /> Models ({modelConnections.length + 1})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'integrations'}
            className={tab === 'integrations' ? 'active' : ''}
            onClick={() => {
              setTab('integrations');
              if (!editing && !isServiceProvider(form.provider)) pickProvider('github');
            }}
          >
            <Icon name="globe" size={14} /> Integrations ({serviceConnections.length})
          </button>
        </div>
      </header>

      {tab === 'models' && (
        <section className="provider-hub-presets">
          <div className="preset-group">
            <div className="preset-group-head">
              <h3>
                <Icon name="cpu" size={14} /> Local Models & Machine CLIs
              </h3>
              <span className="muted small">Private, runs on your hardware or existing logins</span>
            </div>
            <div className="preset-grid">
              {MODEL_PRESETS.filter((p) => p.group === 'local').map((preset) => {
                const cliInfo =
                  preset.provider === 'claude-code'
                    ? localAgents.find((a) => a.id === 'claude')
                    : preset.provider === 'codex'
                      ? localAgents.find((a) => a.id === 'chatgpt')
                      : null;
                const badge = providerBadge(preset.provider as never);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-card${form.provider === preset.provider && form.name === preset.defaultName ? ' active' : ''}`}
                    onClick={() => applyPreset(preset)}
                  >
                    <div className="preset-card-top">
                      <span className={`provider-dot ${badge.tone}`} />
                      <strong>{preset.label}</strong>
                      {cliInfo ? (
                        <span
                          className={`pill push ${cliInfo.installed ? 's-succeeded' : 's-pending'}`}
                        >
                          {cliInfo.installed ? 'Detected' : 'Not installed'}
                        </span>
                      ) : (
                        <span className="locality-pill local push">local</span>
                      )}
                    </div>
                    <p className="muted small">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="preset-group">
            <div className="preset-group-head">
              <h3>
                <Icon name="globe" size={14} /> Remote Cloud APIs
              </h3>
              <span className="muted small">One-click presets for Gemini, ChatGPT & Claude</span>
            </div>
            <div className="preset-grid">
              {MODEL_PRESETS.filter((p) => p.group === 'cloud').map((preset) => {
                const badge = providerBadge(preset.provider as never);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-card${form.provider === preset.provider && form.name === preset.defaultName ? ' active' : ''}`}
                    onClick={() => applyPreset(preset)}
                  >
                    <div className="preset-card-top">
                      <span className={`provider-dot ${badge.tone}`} />
                      <strong>{preset.label}</strong>
                      <span className="locality-pill cloud push">cloud</span>
                    </div>
                    <p className="muted small">{preset.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {saved && !showForm && (
        <p className="ok-note" role="status">
          <Icon name="check" size={14} /> {saved}
        </p>
      )}

      {showForm && (
        <form id="connection-form" className="card" onSubmit={(e) => void submit(e)}>
          <div className="card-head">
            <h2>{editing ? `Edit ${editing.name}` : 'Connect provider'}</h2>
            <button type="button" className="ghost small" onClick={reset}>
              Close
            </button>
          </div>
          <label>
            Connection name
            <input
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="google-gemini"
              pattern="[a-z0-9][a-z0-9-]*"
              required
            />
          </label>
          <label>
            Provider
            <select
              value={form.provider}
              onChange={(e) => pickProvider(e.target.value as ConnectionProvider)}
            >
              {PROVIDERS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {auth &&
            (form.apiKeyKeep ? (
              <div style={{ marginBottom: 12 }}>
                <span style={{ fontWeight: 500, display: 'block', marginBottom: 4 }}>
                  API Key{' '}
                  <span className="muted small">
                    (saved locally, or use <code>env:VAR</code>)
                  </span>
                </span>
                <div className="kept">
                  <span className="muted small">•••••••• saved key</span>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => setForm({ ...form, apiKeyKeep: false, apiKey: '' })}
                  >
                    Replace key
                  </button>
                </div>
              </div>
            ) : (
              <label>
                API Key{' '}
                <span className="muted small">
                  (saved locally, or use <code>env:VAR</code>)
                </span>
                <input
                  type="password"
                  value={form.apiKey}
                  onChange={(e) => set('apiKey', e.target.value)}
                  placeholder={
                    form.provider === 'gemini'
                      ? 'AIza… or env:GEMINI_API_KEY'
                      : form.provider === 'anthropic'
                        ? 'sk-ant-… or env:ANTHROPIC_API_KEY'
                        : 'sk-… or env:OPENAI_API_KEY'
                  }
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
            ))}

          {form.provider !== 'slack' && (
            <label>
              {form.provider === 'claude-code'
                ? 'Path to claude binary'
                : form.provider === 'codex'
                  ? 'Path to codex binary'
                  : 'Endpoint URL'}{' '}
              {!isHttp && <span className="muted small">(blank = {provider?.url})</span>}
              <input
                value={form.baseUrl}
                onChange={(e) => set('baseUrl', e.target.value)}
                placeholder={provider?.url}
                required={isHttp}
                spellCheck={false}
              />
            </label>
          )}

          {isHttp && (
            <>
              <div className="row-actions">
                <label className="grow">
                  Method
                  <select
                    value={form.method}
                    onChange={(e) => set('method', e.target.value as HttpMethod)}
                  >
                    {HTTP_METHODS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="grow">
                  Content-Type
                  <input
                    value={form.contentType}
                    onChange={(e) => set('contentType', e.target.value)}
                    list="content-types"
                    spellCheck={false}
                  />
                  <datalist id="content-types">
                    {CONTENT_TYPES.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </label>
              </div>
              {form.method !== 'GET' && (
                <label>
                  Body template
                  <textarea
                    className="mono"
                    rows={4}
                    value={form.bodyTemplate}
                    onChange={(e) => set('bodyTemplate', e.target.value)}
                    spellCheck={false}
                  />
                </label>
              )}
              <label>
                Reply JSON path <span className="muted small">(blank = auto-detect)</span>
                <input
                  value={form.replyPath}
                  onChange={(e) => set('replyPath', e.target.value)}
                  placeholder="choices.0.message.content"
                  spellCheck={false}
                />
              </label>
            </>
          )}

          {serviceForm && (
            <>
              <p className="muted small">{serviceForm.help}</p>
              {serviceForm.secrets.map((f) => {
                const r = form.headers.find((h) => h.name === f.header);
                const update = (patch: Partial<HeaderRow>) =>
                  set(
                    'headers',
                    r
                      ? form.headers.map((h) => (h === r ? { ...h, ...patch } : h))
                      : [...form.headers, { ...row(f.header, f.prefix ?? ''), ...patch }],
                  );
                if (r?.keep) {
                  return (
                    <div key={f.header}>
                      {f.label}
                      <div className="kept">
                        <span className="muted small">saved value (hidden)</span>
                        <button
                          type="button"
                          className="ghost small"
                          onClick={() => update({ keep: false, value: '' })}
                        >
                          Replace
                        </button>
                      </div>
                    </div>
                  );
                }
                return (
                  <label key={f.header}>
                    {f.label}
                    <input
                      value={(r?.value ?? '').replace(f.prefix ?? '\0', '')}
                      onChange={(e) => update({ value: e.target.value })}
                      placeholder={f.placeholder}
                      required={f.required}
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </label>
                );
              })}
              {serviceForm.settings.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <input
                    value={form.settings[f.key] ?? ''}
                    onChange={(e) => set('settings', { ...form.settings, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    spellCheck={false}
                  />
                </label>
              ))}
            </>
          )}

          {!serviceForm && form.provider !== 'claude-code' && form.provider !== 'codex' && (
            <details className="advanced-headers" open={isHttp || form.headers.length > 0}>
              <summary className="muted small">Advanced custom headers</summary>
              <HeaderRows rows={form.headers} onChange={(rows) => set('headers', rows)} />
            </details>
          )}

          <button type="submit" className="primary apple-cta">
            {editing ? 'Save changes' : 'Save connection'}
          </button>
          {saved && (
            <p className="ok-note small" role="status">
              <Icon name="check" size={14} /> {saved}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}

      <section className="card">
        <div className="card-head">
          <h2>{tab === 'models' ? 'Connected model providers' : 'Connected services'}</h2>
          {tab === 'integrations' && !showForm && (
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                setEditing(null);
                pickProvider('github');
                setShowForm(true);
              }}
            >
              <Icon name="plus" size={13} /> Add integration
            </button>
          )}
        </div>
        {tab === 'integrations' && (
          <p className="slack-banner">
            <span>
              <b>Talk to your agents in Slack.</b> A step-by-step guide sets up the tokens.
            </span>
            <a className="button primary small apple-cta" href="#/connect/slack">
              Connect Slack
            </a>
          </p>
        )}
        <ul className="cards">
          {tab === 'models' && (
            <li className="item">
              <div className="item-head">
                <span className="provider-dot provider-ollama" />
                <strong>Ollama (built-in default)</strong>
                <span className="locality-pill local">local</span>
                <span className={`pill ${defaultOllama?.error ? 's-failed' : 's-succeeded'}`}>
                  {defaultOllama?.error
                    ? 'unreachable'
                    : `${defaultOllama?.models.length ?? 0} models`}
                </span>
                <a href="#/settings" className="button ghost small push">
                  Configure URL
                </a>
              </div>
              <p className="muted small">
                {defaultOllama?.error
                  ? `Start Ollama locally or edit its address in Settings (${defaultOllama.error}).`
                  : defaultOllama?.models.length
                    ? `Available: ${defaultOllama.models.slice(0, 6).join(', ')}${defaultOllama.models.length > 6 ? '…' : ''}`
                    : 'Ready for local models. Pull one with `ollama pull qwen3:8b`.'}
              </p>
            </li>
          )}
          {shownList.map((c) => {
            const source = sources?.find((s) => s.connectionId === c.id);
            return (
              <li key={c.id} className={`item${editing?.id === c.id ? ' editing' : ''}`}>
                <div className="item-head">
                  {!isServiceProvider(c.provider) && (
                    <span className={`provider-dot ${providerBadge(c.provider).tone}`} />
                  )}
                  <strong>{c.name}</strong>
                  <span className="muted mono small">
                    {c.provider} · {c.effectiveUrl}
                  </span>
                  <span className={`locality-pill ${c.isLocal ? 'local' : 'cloud'}`}>
                    {c.isLocal ? 'local' : 'cloud'}
                  </span>
                  {source && !isServiceProvider(c.provider) && (
                    <span className={`pill ${source.error ? 's-needs_attention' : 's-succeeded'}`}>
                      {source.error ? 'check key' : `${source.models.length} models`}
                    </span>
                  )}
                  <div className="item-head-actions push">
                    <button type="button" className="ghost small" onClick={() => edit(c)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ghost danger small"
                      onClick={() => void remove(c)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {Object.keys(c.headers).length > 0 && (
                  <p className="mono small muted">
                    {Object.entries(c.headers)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </p>
                )}
                {Object.keys(c.settings).length > 0 && (
                  <p className="mono small muted">
                    {Object.entries(c.settings)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(' · ')}
                  </p>
                )}
                <TestPanel
                  c={c}
                  {...(editing?.id === c.id
                    ? { onUsePath: (p: string) => set('replyPath', p) }
                    : {})}
                />
              </li>
            );
          })}
          {shownList.length === 0 && (
            <li className="muted small">
              {tab === 'models'
                ? 'Pick a preset card above (Gemini, OpenAI, Claude, or LM Studio) to add a provider.'
                : 'No GitHub or Slack connections yet.'}
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
