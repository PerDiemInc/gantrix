import type { AgentDto, ConnectionDto, DefaultModelDto, SkillDto } from '@gantrix/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { AgentSetup } from '../components/AgentSetup.tsx';
import { AvatarPicker } from '../components/AvatarPicker.tsx';
import { Icon } from '../components/Icon.tsx';
import { ModelCombobox, ModelPicker, ProviderGlyph } from '../components/ModelPicker.tsx';

/** How long one run of this agent's task may take before it is stopped and retried. */
function TimeLimit({ agent, onSaved }: { agent: AgentDto; onSaved: () => void }) {
  const [value, setValue] = useState(agent.stepTimeoutMinutes?.toString() ?? '');
  const [error, setError] = useState('');
  const saved = agent.stepTimeoutMinutes?.toString() ?? '';
  const save = async () => {
    if (value === saved) return;
    setError('');
    try {
      await api.patch(`/api/agents/${agent.id}`, {
        stepTimeoutMinutes: value ? Number(value) : null,
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="agent-limit small">
      <label className="inline">
        Time limit per task
        <input
          type="number"
          min={1}
          max={1440}
          placeholder="none"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
          }}
        />
        min
      </label>
      <span className="muted">
        {saved
          ? 'A task that runs longer is stopped and tried again. Shell commands may run this long.'
          : 'No limit. Shell commands stop after 2 minutes.'}
      </span>
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
/** Which model an existing agent runs on: local Ollama by default, or any connection. */
function RunsOn({
  agent,
  connections,
  onSaved,
}: {
  agent: AgentDto;
  connections: ConnectionDto[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState({
    connectionId: agent.connectionId ?? '',
    model: agent.model ?? '',
  });
  const [error, setError] = useState('');
  const conn = connections.find((c) => c.id === agent.connectionId);
  const save = async () => {
    setError('');
    try {
      await api.patch(`/api/agents/${agent.id}`, {
        connectionId: value.connectionId || null,
        model: value.model || null,
      });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (!editing) {
    return (
      <p className="runs-on small">
        <span className="muted">Runs on</span> <b>{agent.model ?? 'the default model'}</b>{' '}
        <span className="muted">
          ·{' '}
          {conn
            ? `${conn.name} (${conn.provider}${conn.isLocal ? ', local' : ', cloud'})`
            : 'local Ollama'}
        </span>{' '}
        <button
          type="button"
          className="ghost small"
          onClick={() => {
            setValue({ connectionId: agent.connectionId ?? '', model: agent.model ?? '' });
            setEditing(true);
          }}
        >
          Change
        </button>
      </p>
    );
  }
  return (
    <div className="runs-on-edit">
      <ModelPicker connectionId={value.connectionId} model={value.model} onChange={setValue} />
      <div className="row-actions">
        <button type="button" className="primary small" onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="ghost small" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Edit an agent in place: its name, what it does, its instructions and its skills. */
function AgentEditor({
  agent,
  skills,
  onSaved,
}: {
  agent: AgentDto;
  skills: SkillDto[];
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: agent.name,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    maxConcurrency: String(agent.maxConcurrency),
  });
  const [picked, setPicked] = useState(new Set(agent.skills.map((s) => s.id)));
  const [error, setError] = useState('');
  const start = () => {
    setForm({
      name: agent.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      maxConcurrency: String(agent.maxConcurrency),
    });
    setPicked(new Set(agent.skills.map((s) => s.id)));
    setError('');
    setOpen(true);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.patch(`/api/agents/${agent.id}`, {
        name: form.name,
        description: form.description,
        systemPrompt: form.systemPrompt,
        maxConcurrency: Number(form.maxConcurrency),
        skillIds: [...picked],
      });
      setOpen(false);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (!open) {
    return (
      <button type="button" className="ghost small" onClick={start}>
        Edit
      </button>
    );
  }
  return (
    <form className="runs-on-edit" onSubmit={(e) => void save(e)}>
      <label>
        Name
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          pattern="[a-z0-9][a-z0-9-]*"
          required
        />
      </label>
      <label>
        What it does <span className="muted small">(the planner reads this)</span>
        <textarea
          rows={3}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </label>
      <label>
        Extra instructions <span className="muted small">(system prompt)</span>
        <textarea
          rows={4}
          value={form.systemPrompt}
          onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
        />
      </label>
      <label>
        Steps at a time
        <input
          type="number"
          min={1}
          max={16}
          value={form.maxConcurrency}
          onChange={(e) => setForm({ ...form, maxConcurrency: e.target.value })}
        />
      </label>
      <fieldset className="chips">
        <legend className="muted small">Skills</legend>
        {skills.map((s) => (
          <label key={s.id} className="chip">
            <input
              type="checkbox"
              checked={picked.has(s.id)}
              onChange={() => {
                const next = new Set(picked);
                if (next.has(s.id)) next.delete(s.id);
                else next.add(s.id);
                setPicked(next);
              }}
            />{' '}
            {s.name}
          </label>
        ))}
      </fieldset>
      <div className="row-actions">
        <button type="submit" className="primary small">
          Save
        </button>
        <button type="button" className="ghost small" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Chat with an agent in Slack: needs a Slack connection with bot and app tokens. */
function SlackChat({
  agent,
  connections,
  onSaved,
}: {
  agent: AgentDto;
  connections: ConnectionDto[];
  onSaved: () => void;
}) {
  const slack = connections.filter((c) => c.provider === 'slack');
  const current = slack.find((c) => c.id === agent.slackConnectionId);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(agent.slackConnectionId ?? '');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      await api.patch(`/api/agents/${agent.id}`, { slackConnectionId: value || null });
      setEditing(false);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (!editing) {
    return (
      <p className="runs-on small">
        <span className="muted">Slack</span> <b>{current ? `chat via ${current.name}` : 'off'}</b>{' '}
        <button
          type="button"
          className="ghost small"
          onClick={() => {
            setValue(agent.slackConnectionId ?? '');
            setEditing(true);
          }}
        >
          {current ? 'Change' : 'Set up'}
        </button>
      </p>
    );
  }
  return (
    <div className="runs-on-edit">
      <label>
        Slack connection
        <select value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Off: not in Slack</option>
          {slack.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        The agent replies when an allowed person DMs the bot or mentions it:{' '}
        <code>@Gantrix {agent.name}: …</code>. Ask it for its status and it summarizes what it is
        working on. It needs a Slack connection with a bot token, an app-level token and allowed
        user IDs. {slack.length === 0 && <a href="#/connect/slack">Connect Slack first.</a>}
      </p>
      <div className="row-actions">
        <button type="button" className="primary small" onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="ghost small" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The model that plans, judges and runs every agent that has none of its own. Chosen here and
 * kept in the database, so the API and the worker always agree and no restart is needed.
 */
function DefaultModel() {
  const [saved, setSaved] = useState<DefaultModelDto | null>(null);
  const [value, setValue] = useState({ connectionId: '', model: '' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState(false);
  const adopt = (d: DefaultModelDto) => {
    setSaved(d);
    setValue({ connectionId: d.connectionId ?? '', model: d.model ?? '' });
  };
  useEffect(() => {
    api.get<DefaultModelDto>('/api/settings/default-model').then(
      (d) => {
        setSaved(d);
        setValue({ connectionId: d.connectionId ?? '', model: d.model ?? '' });
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  const dirty =
    saved !== null &&
    (value.connectionId !== (saved.connectionId ?? '') || value.model !== (saved.model ?? ''));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setOk(false);
    try {
      adopt(
        await api.put<DefaultModelDto>('/api/settings/default-model', {
          connectionId: value.connectionId || null,
          model: value.model.trim() || null,
        }),
      );
      setOk(true);
      setOpen(false);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <form className="card default-model-bar" onSubmit={(e) => void save(e)}>
      <div className="default-model-summary">
        <div className="default-model-info">
          <span className="muted small">Default model</span>
          {saved ? (
            <>
              <strong className="mono">{saved.effective.model}</strong>
              <span className={`locality-pill ${saved.effective.isLocal ? 'local' : 'cloud'}`}>
                {saved.effective.isLocal ? 'Local' : 'Cloud'}
                {saved.effective.connection ? ` · ${saved.effective.connection}` : ' · Ollama'}
              </span>
            </>
          ) : (
            <span className="muted small">Loading…</span>
          )}
          {ok && !dirty && !open && (
            <span className="ok-note small" role="status">
              <Icon name="check" size={13} /> Saved
            </span>
          )}
        </div>
        <button type="button" className="ghost small" onClick={() => setOpen((v) => !v)}>
          {open ? 'Done' : 'Change'}
        </button>
      </div>
      {open && (
        <div className="default-model-drawer stack">
          <p className="muted small">
            Plans projects, judges every task, and runs agents that don&apos;t specify their own
            model. Changes apply immediately with no restart.
          </p>
          <ModelPicker
            connectionId={value.connectionId}
            model={value.model}
            onChange={(v) => {
              setValue(v);
              setOk(false);
            }}
            emptyLabel={`Built-in (${saved?.builtIn ?? 'qwen3:8b'})`}
            modelServersOnly
          />
          <div className="row-actions">
            <button type="submit" className="primary small apple-cta" disabled={!dirty || busy}>
              {busy ? 'Saving…' : 'Save default'}
            </button>
          </div>
          {error && (
            <p className="error small" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </form>
  );
}

export function AgentsPage() {
  const [agents, setAgents] = useState<AgentDto[]>([]);
  const [skills, setSkills] = useState<SkillDto[]>([]);
  const [connections, setConnections] = useState<ConnectionDto[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pickingModelFor, setPickingModelFor] = useState<string | null>(null);
  const load = () => {
    api.get<AgentDto[]>('/api/agents').then(setAgents);
    api.get<SkillDto[]>('/api/skills').then(setSkills);
    api.get<ConnectionDto[]>('/api/connections').then(setConnections);
  };
  useEffect(load, []);

  const quickAssignModel = async (
    agent: AgentDto,
    next: { connectionId: string; model: string },
  ) => {
    await api.patch(`/api/agents/${agent.id}`, {
      connectionId: next.connectionId || null,
      model: next.model || null,
    });
    setPickingModelFor(null);
    load();
  };

  const remove = async (agent: AgentDto) => {
    if (!confirm(`Remove agent "${agent.name}"? Its unfinished steps will be replanned.`)) return;
    await api.del(`/api/agents/${agent.id}`);
    load();
  };
  return (
    <div className="stack apple-page">
      <header className="page-head">
        <div>
          <h1>Team</h1>
          <p className="muted">
            Your AI company roster — each teammate brings its own skills, model, and Slack presence.
          </p>
        </div>
        <a href="#/new/agent" className="button primary small apple-cta">
          <Icon name="plus" size={13} /> New Agent
        </a>
      </header>

      <DefaultModel />

      {!agents.length ? (
        <section className="card empty">
          <h2>No teammates yet</h2>
          <p className="muted">Add an agent to start building your AI company team.</p>
          <a href="#/new/agent" className="button primary apple-cta">
            <Icon name="plus" size={13} /> New Agent
          </a>
        </section>
      ) : (
        <ul className="agents-grid" aria-label="Team agents">
          {agents.map((a) => {
            const conn = connections.find((c) => c.id === a.connectionId);
            const isLocal = conn ? conn.isLocal : true;
            const isOpen = expandedId === a.id;
            const isPicking = pickingModelFor === a.id;
            return (
              <li key={a.id} className={`agent-card${isOpen || isPicking ? ' expanded' : ''}`}>
                <div className="agent-card-top">
                  <AvatarPicker agent={a} onSaved={load} />
                  <div className="agent-card-title">
                    <strong>{a.name}</strong>
                    <div className="agent-card-meta">
                      <button
                        type="button"
                        className={`agent-model-btn ${isLocal ? 'local' : 'cloud'}${isPicking ? ' active' : ''}`}
                        title="Switch this agent's AI model (Local open-source, OpenAI, Claude, or Gemini)"
                        onClick={() => setPickingModelFor(isPicking ? null : a.id)}
                      >
                        <ProviderGlyph kind={conn?.provider ?? 'ollama'} size={13} />
                        <span>
                          {isLocal ? 'Local' : 'Cloud'} · {a.model ?? 'default'}
                        </span>
                        <Icon name="chevronDown" size={11} />
                      </button>
                      {a.slackConnectionId && (
                        <span className="pill s-succeeded" title="Connected to Slack">
                          Slack
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`ghost small push${isOpen ? ' active' : ''}`}
                    onClick={() => setExpandedId(isOpen ? null : a.id)}
                  >
                    <Icon name="sliders" size={13} /> {isOpen ? 'Done' : 'Configure'}
                  </button>
                </div>

                {isPicking && (
                  <div className="agent-quick-picker">
                    <ModelCombobox
                      compact
                      connectionId={a.connectionId ?? ''}
                      model={a.model ?? ''}
                      onReset={() => void quickAssignModel(a, { connectionId: '', model: '' })}
                      onChange={(next) => void quickAssignModel(a, next)}
                      onClose={() => setPickingModelFor(null)}
                    />
                  </div>
                )}

                <p className="agent-card-desc">
                  {a.description || (
                    <span className="muted">
                      No description yet — add one so the planner knows when to assign tasks.
                    </span>
                  )}
                </p>

                {a.skills.length > 0 && (
                  <div className="chips">
                    {a.skills.map((s) => (
                      <span key={s.id} className="chip">
                        {s.name}
                      </span>
                    ))}
                  </div>
                )}

                {isOpen && (
                  <div className="agent-settings-drawer stack">
                    <RunsOn agent={a} connections={connections} onSaved={load} />
                    <AgentSetup key={`setup-${a.id}`} agent={a} onSaved={load} />
                    <TimeLimit agent={a} onSaved={load} />
                    <SlackChat agent={a} connections={connections} onSaved={load} />
                    <div className="agent-card-foot">
                      <span className="muted small">Concurrency: {a.maxConcurrency} at a time</span>
                      <div className="item-head-actions push">
                        <AgentEditor
                          key={`${a.id}-${a.updatedAt}`}
                          agent={a}
                          skills={skills}
                          onSaved={load}
                        />
                        <button
                          type="button"
                          className="ghost danger small"
                          onClick={() => void remove(a)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
