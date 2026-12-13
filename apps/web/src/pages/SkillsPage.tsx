import {
  type BundledSkillUpdateDto,
  type McpServerConfig,
  SKILL_SEARCH_SOURCES,
  type SkillDetailDto,
  type SkillDraftDto,
  type SkillDto,
  type SkillHitDto,
  type SkillLookupDto,
  type SkillPreviewDto,
  type SkillSearchDto,
  type SkillSearchSource,
  type SkillTestResultDto,
} from '@gantrix/shared';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { ModelCombobox } from '../components/ModelPicker.tsx';
import { bytes } from '../format.ts';

type Source = 'search' | 'link' | 'folder';

const STUDIO_TOOLS: { name: string; label: string; risky?: boolean }[] = [
  { name: 'read_file', label: 'read_file' },
  { name: 'write_file', label: 'write_file' },
  { name: 'edit_file', label: 'edit_file' },
  { name: 'search_files', label: 'search_files' },
  { name: 'list_files', label: 'list_files' },
  { name: 'web_fetch', label: 'web_fetch', risky: true },
  { name: 'shell', label: 'shell', risky: true },
  { name: 'ask_user', label: 'ask_user' },
  { name: 'delegate', label: 'delegate' },
  { name: 'deploy_site', label: 'deploy_site', risky: true },
  { name: 'verify_url', label: 'verify_url' },
];

/** Where a skill came from, as a short label: "github.com/acme/skills/pdf @ a1b2c3d". */
export const sourceLabel = (s: Pick<SkillDto, 'sourceUrl' | 'sourceRef'>): string | null => {
  if (!s.sourceUrl) return null;
  const short = s.sourceUrl
    .replace(/^https:\/\//, '')
    .replace(/\/tree\/[0-9a-f]{40}/, '')
    .replace(/\/$/, '');
  return `${short}${s.sourceRef ? ` @ ${s.sourceRef.slice(0, 7)}` : ''}`;
};

interface McpRow {
  key: number;
  name: string;
  command: string;
  args: string;
}

let mcpKey = 1;
const makeMcpRow = (name = '', command = '', args = ''): McpRow => ({
  key: mcpKey++,
  name,
  command,
  args,
});

function SkillStudio({
  editing,
  onSaved,
  onClose,
}: {
  editing: SkillDetailDto | null;
  onSaved: (notice: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [tools, setTools] = useState<string[]>(
    editing?.manifest.tools ?? [
      'read_file',
      'write_file',
      'edit_file',
      'search_files',
      'list_files',
    ],
  );
  const [autoApprove, setAutoApprove] = useState<string[]>(editing?.manifest.autoApprove ?? []);
  const [mcpRows, setMcpRows] = useState<McpRow[]>(() =>
    editing
      ? Object.entries(editing.manifest.mcpServers).map(([n, s]) =>
          makeMcpRow(n, s.command, s.args.join(' ')),
        )
      : [],
  );
  const [instructions, setInstructions] = useState(editing?.instructions ?? '');
  const [aiPrompt, setAiPrompt] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Dry-run sandbox state
  const [showSandbox, setShowSandbox] = useState(false);
  const [testPrompt, setTestPrompt] = useState(
    'How would you approach a typical task with this skill?',
  );
  const [testModel, setTestModel] = useState<{ connectionId: string; model: string }>({
    connectionId: '',
    model: '',
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<SkillTestResultDto | null>(null);
  const [testError, setTestError] = useState('');

  const approxTokens = Math.max(1, Math.ceil((description.length + instructions.length) / 4));

  const toggleTool = (t: string) => {
    setTools((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
    setAutoApprove((prev) => prev.filter((x) => x !== t));
  };
  const toggleAuto = (t: string) => {
    setAutoApprove((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const draftWithAi = async () => {
    if (aiPrompt.trim().length < 4) return;
    setDrafting(true);
    setError('');
    try {
      const draft = await api.post<SkillDraftDto>('/api/skills/draft', { prompt: aiPrompt.trim() });
      if (!editing) setName(draft.name);
      setDescription(draft.description);
      setTools(draft.tools);
      setInstructions(draft.instructions);
    } catch (err) {
      setError((err as Error).message);
    }
    setDrafting(false);
  };

  const runTest = async () => {
    if (!testPrompt.trim()) return;
    setTesting(true);
    setTestError('');
    setTestResult(null);
    try {
      const res = await api.post<SkillTestResultDto>('/api/skills/test', {
        description,
        instructions,
        prompt: testPrompt.trim(),
        ...(testModel.connectionId ? { connectionId: testModel.connectionId } : {}),
        ...(testModel.model ? { model: testModel.model } : {}),
      });
      setTestResult(res);
    } catch (err) {
      setTestError((err as Error).message);
    }
    setTesting(false);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const mcpServers: Record<string, McpServerConfig> = {};
    for (const r of mcpRows) {
      if (!r.name.trim() || !r.command.trim()) continue;
      mcpServers[r.name.trim()] = {
        command: r.command.trim(),
        args: r.args.trim() ? r.args.trim().split(/\s+/) : [],
      };
    }
    try {
      if (editing) {
        const res = await api.put<{
          skill: SkillDto;
          previousVersion: string;
          migratedAgents: number;
        }>(`/api/skills/${editing.id}`, {
          name: editing.name,
          description,
          tools,
          autoApprove,
          mcpServers,
          instructions,
        });
        onSaved(
          `Updated ${res.skill.name} ${res.previousVersion} → v${res.skill.version}${res.migratedAgents ? ` (migrated ${res.migratedAgents} agent${res.migratedAgents === 1 ? '' : 's'})` : ''}.`,
        );
      } else {
        const created = await api.post<SkillDto>('/api/skills/create', {
          name,
          description,
          tools,
          autoApprove,
          mcpServers,
          instructions,
        });
        onSaved(`Created skill ${created.name} v${created.version}.`);
      }
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <section
      className="card skill-studio"
      aria-label={editing ? `Edit ${editing.name}` : 'Create skill'}
    >
      <div className="card-head">
        <div>
          <h2>
            {editing
              ? `Skill Studio · Editing ${editing.name} (v${editing.version})`
              : 'Skill Studio · New Skill'}
          </h2>
          <p className="muted small">
            {editing
              ? 'Saving automatically bumps the patch version, records a fresh checksum, and migrates all attached agents.'
              : 'Create a reusable skill with built-in tools, MCP servers, and Markdown instructions.'}
          </p>
        </div>
        <button type="button" className="ghost small" onClick={onClose}>
          Close
        </button>
      </div>

      {/* AI Draft Assistant */}
      <div className="studio-ai-bar">
        <Icon name="sparkles" size={14} />
        <input
          value={aiPrompt}
          onChange={(e) => setAiPrompt(e.target.value)}
          placeholder="Describe what this skill should teach an agent… (e.g. Postgres query optimizer & migration reviewer)"
          aria-label="Draft skill with AI"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void draftWithAi();
            }
          }}
        />
        <button
          type="button"
          className="ghost small"
          disabled={drafting || aiPrompt.trim().length < 4}
          onClick={() => void draftWithAi()}
        >
          {drafting ? 'Drafting…' : 'Draft with AI'}
        </button>
      </div>

      <form className="stack" onSubmit={(e) => void save(e)}>
        <div className="columns">
          <label>
            Skill name <span className="muted small">(lowercase-slug)</span>
            <input
              className="mono"
              value={name}
              disabled={Boolean(editing)}
              onChange={(e) => setName(e.target.value.toLowerCase())}
              pattern="[a-z0-9][a-z0-9-]*"
              placeholder="postgres-reviewer"
              required
            />
          </label>
          <label>
            Description
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Reviews SQL migrations, indexes, and slow queries."
              required
            />
          </label>
        </div>

        <fieldset>
          <legend className="small">Built-in tools</legend>
          <div className="chips">
            {STUDIO_TOOLS.map((t) => {
              const on = tools.includes(t.name);
              return (
                <button
                  key={t.name}
                  type="button"
                  className={`chip${on ? ' active-chip' : ''}`}
                  onClick={() => toggleTool(t.name)}
                >
                  {on ? '✓ ' : '+ '}
                  {t.label}
                </button>
              );
            })}
          </div>
          {tools.some((t) => t === 'web_fetch' || t === 'verify_url') && (
            <div className="row-actions">
              <span className="muted small">Auto-approve (never shell/deploy):</span>
              {tools
                .filter((t) => t === 'web_fetch' || t === 'verify_url')
                .map((t) => (
                  <label key={t} className="check" style={{ marginBottom: 0 }}>
                    <input
                      type="checkbox"
                      checked={autoApprove.includes(t)}
                      onChange={() => toggleAuto(t)}
                    />
                    {t}
                  </label>
                ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend className="small">MCP Servers (optional)</legend>
          {mcpRows.map((r) => (
            <div key={r.key} className="studio-mcp-row">
              <input
                value={r.name}
                onChange={(e) =>
                  setMcpRows((rows) =>
                    rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)),
                  )
                }
                placeholder="server-name"
                aria-label="MCP server name"
              />
              <input
                value={r.command}
                onChange={(e) =>
                  setMcpRows((rows) =>
                    rows.map((x) => (x.key === r.key ? { ...x, command: e.target.value } : x)),
                  )
                }
                placeholder="npx"
                aria-label="MCP command"
              />
              <input
                value={r.args}
                onChange={(e) =>
                  setMcpRows((rows) =>
                    rows.map((x) => (x.key === r.key ? { ...x, args: e.target.value } : x)),
                  )
                }
                placeholder="-y some-mcp-server"
                aria-label="MCP args"
              />
              <button
                type="button"
                className="ghost danger small"
                onClick={() => setMcpRows((rows) => rows.filter((x) => x.key !== r.key))}
              >
                <Icon name="x" size={13} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ghost small"
            onClick={() => setMcpRows((rows) => [...rows, makeMcpRow()])}
          >
            <Icon name="plus" size={12} /> Add MCP server
          </button>
        </fieldset>

        <label>
          <div className="row-actions" style={{ marginTop: 0 }}>
            <span>Instructions (SKILL.md Markdown)</span>
            <span className="model-tag mono">~{approxTokens.toLocaleString()} tokens</span>
          </div>
          <textarea
            className="mono"
            rows={10}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Write clear, step-by-step instructions, checklists, and output formats…"
          />
        </label>

        <div className="row-actions">
          <button type="button" className="ghost small" onClick={() => setShowSandbox((v) => !v)}>
            <Icon name="play" size={13} />{' '}
            {showSandbox ? 'Hide Test Sandbox' : 'Test Skill Sandbox'}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={saving || !name.trim() || !description.trim()}
          >
            <Icon name="check" size={14} />{' '}
            {saving ? 'Saving…' : editing ? 'Save New Version & Migrate Agents' : 'Create Skill'}
          </button>
        </div>

        {error && (
          <p className="error small" role="alert">
            {error}
          </p>
        )}
      </form>

      {showSandbox && (
        <div className="studio-sandbox stack">
          <h3>Dry-Run Skill Sandbox</h3>
          <p className="muted small">
            Test how a local or cloud model responds with these instructions before attaching to
            your team (no tools run).
          </p>
          <ModelCombobox
            modelServersOnly
            connectionId={testModel.connectionId}
            model={testModel.model}
            onChange={setTestModel}
          />
          <div className="row-actions">
            <input
              className="grow"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              placeholder="Sample user prompt…"
              aria-label="Sample prompt"
            />
            <button
              type="button"
              className="primary small"
              disabled={testing || !testPrompt.trim()}
              onClick={() => void runTest()}
            >
              {testing ? 'Running…' : 'Run Dry-Run'}
            </button>
          </div>
          {testError && (
            <p className="error small" role="alert">
              {testError}
            </p>
          )}
          {testResult && (
            <div className="studio-test-output">
              <div className="muted small mono">
                {testResult.model} · {testResult.ms} ms · ~{testResult.estimatedPromptTokens} prompt
                tokens
              </div>
              <pre className="output">{testResult.reply}</pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** What the skill can do on this machine, then what it says, so the yes is an informed one. */
function Review({
  skill,
  busy,
  error,
  onInstall,
  onCancel,
}: {
  skill: SkillPreviewDto;
  busy: boolean;
  error: string;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const cautions = skill.warnings.filter((w) => w.level === 'caution').length;
  return (
    <section className="skill-review" aria-label={`Review ${skill.name}`}>
      <div className="item-head">
        <strong>{skill.name}</strong>
        <span className="muted mono small">v{skill.version}</span>
        {cautions > 0 && (
          <span className="pill s-awaiting_approval">
            <Icon name="alert" size={12} /> {cautions} to check
          </span>
        )}
      </div>
      <p>{skill.description}</p>
      <p className="muted small">
        From{' '}
        <a href={skill.sourceUrl} target="_blank" rel="noopener noreferrer">
          {skill.source}
        </a>
        {skill.commit && (
          <>
            {' '}
            at commit <code>{skill.commit.slice(0, 7)}</code> (pinned)
          </>
        )}
        .
      </p>

      <h3>What it can do on this machine</h3>
      <ul className="skill-warnings">
        {skill.warnings.map((w) => (
          <li key={w.text} className={w.level}>
            <Icon name={w.level === 'caution' ? 'alert' : 'dot'} size={14} /> {w.text}
          </li>
        ))}
      </ul>

      <details>
        <summary>Instructions the agent will follow</summary>
        <pre className="output">{skill.instructions || '(none)'}</pre>
      </details>
      <details>
        <summary>
          {skill.files.length} file{skill.files.length === 1 ? '' : 's'}, {bytes(skill.totalBytes)}
        </summary>
        <ul className="skill-files mono small">
          {skill.files.map((f) => (
            <li key={f.path}>
              {f.path} <span className="muted">{bytes(f.size)}</span>
            </li>
          ))}
        </ul>
      </details>

      <label className="check">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />I
        have read what this skill can do and want to install it.
      </label>
      <div className="row-actions">
        <button type="button" className="primary" disabled={!agreed || busy} onClick={onInstall}>
          {busy ? 'Installing…' : `Install ${skill.name}`}
        </button>
        <button type="button" className="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

const SOURCE_LOOK: Record<SkillSearchSource, { label: string; hint: string }> = {
  'skills-sh': { label: 'skills.sh', hint: 'A directory of skills with install counts' },
  featured: { label: 'Featured collections', hint: 'Anthropic’s skills and Gantrix’s examples' },
  github: { label: 'GitHub repositories', hint: 'Repositories tagged as holding skills' },
  'github-code': {
    label: 'Inside GitHub repos',
    hint: 'SKILL.md files on GitHub; needs a GitHub connection',
  },
};
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

function Hit({ hit, busy, onReview }: { hit: SkillHitDto; busy: boolean; onReview: () => void }) {
  return (
    <li className="item skill-hit">
      <div className="item-head">
        <strong>{hit.name}</strong>
        <span className="chip">{hit.sourceLabel}</span>
        {hit.installs !== null && (
          <span className="muted small num">{compact.format(hit.installs)} installs</span>
        )}
        {hit.stars !== null && (
          <span className="muted small num">★ {compact.format(hit.stars)}</span>
        )}
        <button type="button" className="ghost small push" disabled={busy} onClick={onReview}>
          {hit.kind === 'repo' ? 'See its skills' : 'Review'}
        </button>
      </div>
      {hit.description && hit.description !== hit.repo && <p>{hit.description}</p>}
      <p className="muted mono small">
        {hit.repo}
        {hit.path ? `/${hit.path}` : ''}
      </p>
    </li>
  );
}

function OnlineInstall({
  mode,
  onInstalled,
}: {
  mode: 'search' | 'link';
  onInstalled: (skill: SkillDto) => void;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<SkillLookupDto | null>(null);
  const [error, setError] = useState('');
  const [installError, setInstallError] = useState('');
  const [done, setDone] = useState<SkillDto | null>(null);
  const [query, setQuery] = useState('');
  const [sources, setSources] = useState<Set<SkillSearchSource>>(new Set(SKILL_SEARCH_SOURCES));
  const [results, setResults] = useState<SkillSearchDto | null>(null);
  const [searching, setSearching] = useState(false);
  const review = useRef<HTMLDivElement>(null);

  const search = async (q: string, from: Iterable<SkillSearchSource>) => {
    setSearching(true);
    setError('');
    try {
      const params = new URLSearchParams({ q, sources: [...from].join(',') });
      setResults(await api.get<SkillSearchDto>(`/api/skills/search?${params}`));
    } catch (err) {
      setError((err as Error).message);
    }
    setSearching(false);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the tab opens
  useEffect(() => {
    if (mode === 'search') void search('', ['featured']);
  }, [mode]);

  const look = async (link: string) => {
    setBusy(true);
    setError('');
    setInstallError('');
    setDone(null);
    setFound(null);
    try {
      setFound(await api.post<SkillLookupDto>('/api/skills/lookup', { url: link }));
      setTimeout(
        () => review.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
        50,
      );
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const install = async (skill: SkillPreviewDto) => {
    setBusy(true);
    setInstallError('');
    try {
      const installed = await api.post<SkillDto>('/api/skills/install-online', {
        previewId: skill.id,
        checksum: skill.checksum,
      });
      setDone(installed);
      setFound(null);
      setUrl('');
      onInstalled(installed);
    } catch (err) {
      setInstallError((err as Error).message);
    }
    setBusy(false);
  };
  const toggle = (s: SkillSearchSource) =>
    setSources((cur) => {
      const next = new Set(cur);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  const grouped = (results?.hits ?? []).reduce<Map<string, SkillHitDto[]>>((m, h) => {
    const key = h.source === 'featured' ? 'Featured collections' : h.sourceLabel;
    m.set(key, [...(m.get(key) ?? []), h]);
    return m;
  }, new Map());

  return (
    <>
      {mode === 'search' ? (
        <>
          <p className="muted small">Search skills.sh, GitHub and featured collections at once.</p>
          <form
            className="row-actions"
            onSubmit={(e) => {
              e.preventDefault();
              void search(query, sources);
            }}
          >
            <label className="sr-only" htmlFor="skill-query">
              Search for a skill
            </label>
            <input
              id="skill-query"
              className="grow"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What should it do? e.g. pdf, frontend design, code review"
              maxLength={100}
            />
            <button type="submit" className="primary" disabled={searching || !sources.size}>
              {searching ? 'Searching…' : 'Search'}
            </button>
          </form>
          <fieldset className="skill-sources">
            <legend className="sr-only">Where to search</legend>
            {SKILL_SEARCH_SOURCES.map((s) => (
              <label key={s} className="check" title={SOURCE_LOOK[s].hint}>
                <input type="checkbox" checked={sources.has(s)} onChange={() => toggle(s)} />
                {SOURCE_LOOK[s].label}
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <>
          <p className="muted small">
            Paste a GitHub link, skills.sh page, or direct <code>SKILL.md</code> link.
          </p>
          <form
            className="row-actions"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void look(url.trim());
            }}
          >
            <label className="sr-only" htmlFor="skill-url">
              Link to a skill
            </label>
            <input
              id="skill-url"
              className="grow mono"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/owner/repo/tree/main/skills/my-skill"
              spellCheck={false}
              required
            />
            <button type="submit" className="primary" disabled={busy || !url.trim()}>
              {busy && !found ? 'Looking…' : 'Review'}
            </button>
          </form>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="ok-note" role="status">
          <Icon name="check" size={14} /> Installed <b>{done.name}</b> {done.version}.
        </p>
      )}
      <div ref={review}>
        {found?.kind === 'choices' && (
          <section aria-label="Skills in this place">
            <h3>
              {found.choices.length} skill{found.choices.length === 1 ? '' : 's'} in {found.source}
            </h3>
            <ul className="cards">
              {found.choices.map((c) => (
                <li key={c.path} className="item">
                  <div className="item-head">
                    <strong>{c.name}</strong>
                    <span className="muted mono small">{c.path}</span>
                    <button
                      type="button"
                      className="ghost small push"
                      disabled={busy}
                      onClick={() => {
                        setUrl(c.url);
                        void look(c.url);
                      }}
                    >
                      Review
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {found?.kind === 'skill' && (
          <Review
            skill={found}
            busy={busy}
            error={installError}
            onInstall={() => void install(found)}
            onCancel={() => setFound(null)}
          />
        )}
      </div>
      {mode === 'search' && results && (
        <div className="skill-results">
          {[...grouped].map(([label, hits]) => (
            <section key={label} aria-label={label}>
              <h3>
                {label} <span className="muted small num">{hits.length}</span>
              </h3>
              <ul className="cards">
                {hits.map((h) => (
                  <Hit key={h.id} hit={h} busy={busy} onReview={() => void look(h.url)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export function SkillsPage() {
  const [skills, setSkills] = useState<SkillDto[]>([]);
  const [updates, setUpdates] = useState<BundledSkillUpdateDto[]>([]);
  const [source, setSource] = useState<Source>('search');
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [studioOpen, setStudioOpen] = useState(false);
  const [editing, setEditing] = useState<SkillDetailDto | null>(null);
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const [showInstall, setShowInstall] = useState(false);
  const [query, setQuery] = useState('');

  const filteredSkills = skills.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.manifest.tools.some((t) => t.toLowerCase().includes(q))
    );
  });

  const upgradeAllBundled = async () => {
    setUpgrading('__all__');
    setError('');
    setNotice('');
    let count = 0;
    try {
      for (const u of updates) {
        await api.post('/api/skills/upgrade-bundled', { name: u.name });
        count++;
      }
      setNotice(`Updated ${count} starter skill${count === 1 ? '' : 's'}.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setUpgrading(null);
  };

  const load = useCallback(() => {
    void api
      .get<SkillDto[]>('/api/skills')
      .then(setSkills)
      .catch(() => {});
    void api
      .get<BundledSkillUpdateDto[]>('/api/skills/updates')
      .then(setUpdates)
      .catch(() => setUpdates([]));
  }, []);
  useEffect(load, [load]);

  const openEdit = async (skill: SkillDto) => {
    setError('');
    try {
      const detail = await api.get<SkillDetailDto>(`/api/skills/${skill.id}`);
      setEditing(detail);
      setStudioOpen(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const upgradeBundled = async (u: BundledSkillUpdateDto) => {
    setUpgrading(u.name);
    setError('');
    setNotice('');
    try {
      const res = await api.post<{ skill: SkillDto; migratedAgents: number }>(
        '/api/skills/upgrade-bundled',
        { name: u.name },
      );
      setNotice(
        `${u.action === 'update' ? 'Updated' : 'Installed'} ${res.skill.name} v${res.skill.version}${res.migratedAgents ? ` (migrated ${res.migratedAgents} agent${res.migratedAgents === 1 ? '' : 's'})` : ''}.`,
      );
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setUpgrading(null);
  };

  const install = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/api/skills', { path });
      setPath('');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (skill: SkillDto) => {
    if (!confirm(`Remove skill "${skill.name}" ${skill.version}?`)) return;
    try {
      await api.del(`/api/skills/${skill.id}`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="stack apple-page">
      <header className="page-head">
        <div>
          <h1>Skills &amp; MCP Tools</h1>
          <p className="muted">
            Create, edit, test, and version agent skills directly in Skill Studio, or install from
            GitHub &amp; skills.sh.
          </p>
        </div>
        <div className="row-actions" style={{ marginTop: 0 }}>
          <button type="button" className="ghost small" onClick={() => setShowInstall((v) => !v)}>
            <Icon name="globe" size={14} />{' '}
            {showInstall ? 'Hide Online Search' : 'Install Online / Folder'}
          </button>
          <button
            type="button"
            className="primary small apple-cta"
            onClick={() => {
              setEditing(null);
              setStudioOpen(true);
            }}
          >
            <Icon name="plus" size={13} /> Create Skill
          </button>
        </div>
      </header>

      {notice && (
        <p className="ok-note" role="status">
          <Icon name="check" size={14} /> {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {studioOpen && (
        <SkillStudio
          key={editing?.id ?? 'new'}
          editing={editing}
          onSaved={(msg) => {
            setNotice(msg);
            setStudioOpen(false);
            setEditing(null);
            load();
          }}
          onClose={() => {
            setStudioOpen(false);
            setEditing(null);
          }}
        />
      )}

      {updates.length > 0 && (
        <section className="card" aria-label="Bundled skill updates">
          <div className="card-head">
            <h2>
              <Icon name="sparkles" size={14} /> Starter Skill Updates ({updates.length})
            </h2>
            {updates.length > 1 && (
              <button
                type="button"
                className="primary small apple-cta"
                disabled={upgrading !== null}
                onClick={() => void upgradeAllBundled()}
              >
                {upgrading === '__all__' ? 'Updating…' : `Update all (${updates.length})`}
              </button>
            )}
          </div>
          <ul className="cards">
            {updates.map((u) => (
              <li key={u.name} className="item">
                <div className="item-head">
                  <strong>{u.name}</strong>
                  <span className="pill s-running">
                    {u.action === 'update'
                      ? `v${u.installedVersion} → v${u.availableVersion}`
                      : `New · v${u.availableVersion}`}
                  </span>
                  <button
                    type="button"
                    className="primary small push"
                    disabled={upgrading === u.name}
                    onClick={() => void upgradeBundled(u)}
                  >
                    {upgrading === u.name
                      ? 'Updating…'
                      : u.action === 'update'
                        ? 'Update'
                        : 'Install'}
                  </button>
                </div>
                <p className="muted small">{u.description}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showInstall && (
        <section className="card">
          <div className="card-head">
            <h2>Install a skill</h2>
            <div className="segmented small-seg" role="tablist" aria-label="Where from">
              {(
                [
                  ['search', 'Search online'],
                  ['link', 'From a link'],
                  ['folder', 'From this machine'],
                ] as const
              ).map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={source === key}
                  className={source === key ? 'active' : ''}
                  onClick={() => setSource(key)}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          {source !== 'folder' ? (
            <OnlineInstall key={source} mode={source} onInstalled={load} />
          ) : (
            <form onSubmit={(e) => void install(e)}>
              <p className="muted small">
                Paste an absolute path to a folder containing <code>SKILL.md</code>.
              </p>
              <div className="row-actions">
                <input
                  className="grow mono"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="/Users/you/skills/web-researcher"
                  required
                />
                <button type="submit" className="primary">
                  Install
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="stack" aria-label="Installed skills">
        <div className="threads-section-bar">
          <h2>Installed Skills ({filteredSkills.length})</h2>
          {skills.length > 0 && (
            <div className="apple-search-input">
              <Icon name="search" size={13} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter skills…"
                aria-label="Filter installed skills"
              />
            </div>
          )}
        </div>
        {!skills.length && <p className="muted">No skills installed yet.</p>}
        {skills.length > 0 && !filteredSkills.length && (
          <p className="muted small">No skills match &ldquo;{query}&rdquo;.</p>
        )}
        <ul className="skills-grid">
          {filteredSkills.map((s) => (
            <li key={s.id} className="skill-card">
              <div className="item-head">
                <strong>{s.name}</strong>
                <span className="muted mono small">v{s.version}</span>
                <div className="item-head-actions push">
                  <button type="button" className="ghost small" onClick={() => void openEdit(s)}>
                    <Icon name="edit" size={12} /> Edit
                  </button>
                  <button
                    type="button"
                    className="ghost danger small"
                    onClick={() => void remove(s)}
                  >
                    Remove
                  </button>
                </div>
              </div>
              <p className="agent-card-desc">{s.description}</p>
              <div className="chips">
                {s.manifest.tools.map((t) => (
                  <span key={t} className={`chip ${t === 'shell' ? 'warn' : ''}`}>
                    {t}
                  </span>
                ))}
                {Object.keys(s.manifest.mcpServers).map((m) => (
                  <span key={m} className="chip mcp">
                    MCP: {m}
                  </span>
                ))}
              </div>
              {s.manifest.autoApprove.length > 0 && (
                <p className="muted small" style={{ margin: 0 }}>
                  Auto-approved: {s.manifest.autoApprove.join(', ')}
                </p>
              )}
              {s.sourceUrl && (
                <p className="muted small" style={{ margin: 0 }}>
                  From{' '}
                  <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {sourceLabel(s)}
                  </a>
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
