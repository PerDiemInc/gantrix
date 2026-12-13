import {
  type AgentModelChoice,
  EXAMPLES,
  isTerminal,
  type JobDto,
  type LiveAgentDto,
  type LiveDto,
  LOCAL_AGENTS,
  type LocalAgentDto,
  type LocalAgentId,
  OKR_EXAMPLE,
  parseEnvText,
  projectTitle,
  type TaskDto,
  type TaskListItem,
} from '@gantrix/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import {
  JobFailureBanner,
  JobFailureConfirmationModal,
  JobsPanel,
} from '../components/JobsPanel.tsx';
import { ModelCombobox } from '../components/ModelPicker.tsx';
import { useSlackStatus } from '../components/ProjectControls.tsx';
import { PrScanSettings } from '../components/PrScanSettings.tsx';
import { SlackAgents } from '../components/SlackAgents.tsx';
import { Avatar, nowText, StatusPill, TaskProgress } from '../components/ui.tsx';
import { ago, duration, label } from '../format.ts';
import { go, useAgents, useLive } from '../hooks.ts';
import { LivePage } from './LivePage.tsx';

const TIME_PRESETS: [number, string][] = [
  [60, '1 h'],
  [180, '3 h'],
  [480, '8 h'],
];

const TEAM_PRESETS: { id: string; label: string; agents: string[]; hint: string }[] = [
  {
    id: 'web',
    label: 'Web Build Squad',
    agents: ['cpo', 'designer', 'engineer'],
    hint: 'Brief, mockups & deployed site',
  },
  {
    id: 'code',
    label: 'Code & Security',
    agents: ['cto', 'engineer', 'ciso'],
    hint: 'Architecture, build & audit',
  },
  {
    id: 'exec',
    label: 'Exec Strategy',
    agents: ['cpo', 'cto', 'cmo', 'cro'],
    hint: 'Product, tech, marketing & GTM',
  },
  {
    id: 'deploy',
    label: 'Cloud Deploy',
    agents: ['engineer', 'devops', 'aws-engineer'],
    hint: 'Ship & infrastructure plan',
  },
];

export function NewProject({
  onClose,
  embedded = false,
}: {
  onClose: () => void;
  embedded?: boolean;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const slackStatus = useSlackStatus();
  const [slackChoice, setSlackChoice] = useState<boolean | null>(null);
  const slack = slackChoice ?? Boolean(slackStatus?.posts);
  const [goal, setGoal] = useState('');
  const [minutes, setMinutes] = useState('180');
  const [askChoice, setAskChoice] = useState<boolean | null>(null);
  const [serverApproveAll, setServerApproveAll] = useState(true);
  const askFirst = askChoice ?? !serverApproveAll;
  useEffect(() => {
    api.get<{ approveAll: boolean }>('/api/settings').then(
      (s) => setServerApproveAll(s.approveAll),
      () => {},
    );
  }, []);
  const [keepGoing, setKeepGoing] = useState(false);
  const [liveCheck, setLiveCheck] = useState(false);
  const [envText, setEnvText] = useState('');
  const env = parseEnvText(envText);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState('');
  const [draftError, setDraftError] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const agents = useAgents();
  const [team, setTeam] = useState<Set<string>>(new Set());
  const [models, setModels] = useState<Record<string, AgentModelChoice>>({});
  const [editingModel, setEditingModel] = useState<string | null>(null);
  const toggle = (id: string) =>
    setTeam((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const members = [...agents.values()].filter((a) => team.has(a.id));
  const [offload, setOffload] = useState<LocalAgentId | ''>('');
  const [localAgents, setLocalAgents] = useState<LocalAgentDto[]>([]);
  useEffect(() => {
    api
      .get<LocalAgentDto[]>('/api/local-agents')
      .then(setLocalAgents)
      .catch(() => setLocalAgents([]));
  }, []);

  const applyTeamPreset = (names: string[]) => {
    const matched = [...agents.values()]
      .filter((a) => names.includes(a.name.toLowerCase()))
      .map((a) => a.id);
    setTeam(new Set(matched));
  };

  const draftGoal = async () => {
    const sourceText = description.trim() || goal.trim();
    if (sourceText.length < 10) return;
    setDrafting(true);
    setDraftError('');
    try {
      const okr = await api.post<{ objective: string; keyResults: string[] }>(
        '/api/tasks/suggest-goal',
        { description: sourceText },
      );
      setGoal(
        `Objective: ${okr.objective}\nKey results:\n${okr.keyResults.map((k, i) => `${i + 1}. ${k}`).join('\n')}`,
      );
    } catch (err) {
      setDraftError((err as Error).message);
    }
    setDrafting(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    setBusy(true);
    setError('');
    try {
      const chosenModels = Object.fromEntries(
        Object.entries(models).filter(([id]) => team.has(id)),
      );
      const task = await api.post<TaskDto>('/api/tasks', {
        goal,
        ...(name.trim() ? { name } : {}),
        ...(description.trim() ? { description } : {}),
        ...(slackStatus?.posts ? { slack } : {}),
        budget: {
          ...(minutes ? { maxMinutes: Number(minutes) } : {}),
          ...(keepGoing ? { keepGoing: true } : {}),
        },
        ...(liveCheck ? { liveCheck: true } : {}),
        ...(Object.keys(env.vars).length ? { shellEnv: env.vars } : {}),
        ...(askChoice === null ? {} : { approveAll: !askChoice }),
        ...(team.size ? { agentIds: [...team] } : {}),
        ...(Object.keys(chosenModels).length ? { agentModels: chosenModels } : {}),
        ...(offload ? { offload } : {}),
      });
      go(`/projects/${task.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const optionSummary = [
    team.size > 0 ? `${team.size} agents` : null,
    offload ? LOCAL_AGENTS[offload].label : null,
    askFirst ? 'Ask first' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <form
      className={`launchpad-card${embedded ? ' embedded' : ''}`}
      onSubmit={(e) => void submit(e)}
    >
      {!embedded && (
        <div className="launchpad-head">
          <h2>New project</h2>
          <button type="button" className="ghost small" onClick={onClose}>
            Close
          </button>
        </div>
      )}

      {/* Calm Apple-style Composer */}
      <div className="launchpad-prompt-box">
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="Describe a goal for your AI team… (⌘↵ to start)"
          rows={embedded ? 3 : 4}
          required
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && goal.trim() && !busy) {
              void submit(e);
            }
          }}
        />

        <div className="launchpad-toolbar">
          <div className="launchpad-toolbar-left">
            <button
              type="button"
              className={`ghost small${showAdvanced ? ' active' : ''}`}
              onClick={() => setShowAdvanced((v) => !v)}
            >
              <Icon name="sliders" size={13} />
              {optionSummary ? optionSummary : 'Options'}
            </button>
          </div>

          <div className="launchpad-toolbar-right">
            <button
              type="submit"
              className="primary small apple-cta"
              disabled={busy || !goal.trim() || env.errors.length > 0}
            >
              {busy ? 'Starting…' : 'Start'} <Icon name="play" size={11} />
            </button>
          </div>
        </div>
      </div>

      {members.length > 0 && (
        <div className="composer-agents-bar">
          {members.map((a) => {
            const choice = models[a.id];
            const modelLabel = choice?.model
              ? choice.model
              : offload
                ? LOCAL_AGENTS[offload].label
                : (a.model ?? 'default');
            const isEditing = editingModel === a.id;
            return (
              <div key={a.id} className="composer-agent-chip-wrap">
                <div className={`composer-agent-pill${isEditing ? ' active' : ''}`}>
                  <button
                    type="button"
                    className="composer-agent-pill-main"
                    onClick={() => setEditingModel(isEditing ? null : a.id)}
                  >
                    <Avatar name={a.name} avatar={a.avatar} size={16} />
                    <span>@{a.name}</span>
                    <span className="mono muted">{modelLabel}</span>
                    <Icon name="chevronDown" size={11} />
                  </button>
                  <button
                    type="button"
                    className="composer-agent-remove"
                    title={`Remove @${a.name} from squad`}
                    aria-label={`Remove @${a.name} from squad`}
                    onClick={() => {
                      toggle(a.id);
                      if (editingModel === a.id) setEditingModel(null);
                    }}
                  >
                    <Icon name="x" size={11} />
                  </button>
                </div>
                {isEditing && (
                  <div className="composer-popover t3-mp-popover">
                    <div className="composer-popover-head t3-mp-pop-bar">
                      <strong>Model for @{a.name}</strong>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Close model picker"
                        onClick={() => setEditingModel(null)}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </div>
                    <ModelCombobox
                      compact
                      connectionId={(choice ? choice.connectionId : a.connectionId) ?? ''}
                      model={(choice ? choice.model : a.model) ?? ''}
                      accessLabel={askFirst ? 'Ask first' : 'Full access'}
                      onReset={() => {
                        const { [a.id]: _, ...rest } = models;
                        setModels(rest);
                        setEditingModel(null);
                      }}
                      onChange={(v) => {
                        setModels({
                          ...models,
                          [a.id]: {
                            connectionId: v.connectionId || null,
                            model: v.model || null,
                          },
                        });
                        setEditingModel(null);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Progressive-Disclosure Options Drawer */}
      {showAdvanced && (
        <div className="launchpad-advanced stack">
          <div className="launchpad-options-row">
            <div className="segmented tiny-seg" role="tablist" aria-label="Model runtime">
              <button
                type="button"
                role="tab"
                aria-selected={offload === ''}
                className={offload === '' ? 'active' : ''}
                onClick={() => setOffload('')}
                title="Each agent uses its configured Local, Gemini, ChatGPT, or Claude model"
              >
                Agent Models
              </button>
              {localAgents.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="tab"
                  aria-selected={offload === a.id}
                  className={offload === a.id ? 'active' : ''}
                  disabled={!a.installed}
                  title={
                    a.installed
                      ? `Run all agents on ${a.label} (${a.version ?? 'installed'})`
                      : `${a.label} CLI not detected on this machine`
                  }
                  onClick={() => setOffload(a.id)}
                >
                  {a.label}
                </button>
              ))}
            </div>

            <div className="segmented tiny-seg" role="tablist" aria-label="Approval mode">
              <button
                type="button"
                role="tab"
                aria-selected={!askFirst}
                className={!askFirst ? 'active' : ''}
                onClick={() => setAskChoice(false)}
                title="Run tools automatically"
              >
                Auto
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={askFirst}
                className={askFirst ? 'active' : ''}
                onClick={() => setAskChoice(true)}
                title="Ask before shell, web, MCP, and email tools"
              >
                Ask first
              </button>
            </div>
          </div>

          <div className="launchpad-presets">
            <span className="muted small">Squad:</span>
            <button
              type="button"
              className={`chip${team.size === 0 ? ' active-chip' : ''}`}
              onClick={() => setTeam(new Set())}
            >
              All Agents
            </button>
            {TEAM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="chip"
                title={preset.hint}
                onClick={() => applyTeamPreset(preset.agents)}
              >
                {preset.label}
              </button>
            ))}
            {Object.entries(EXAMPLES).map(([key, ex]) => (
              <button
                key={key}
                type="button"
                className="chip"
                onClick={() => {
                  setName(ex.title);
                  setDescription(ex.description);
                  setGoal(ex.goal);
                  setMinutes(String(ex.maxMinutes));
                  applyTeamPreset([...ex.agents]);
                }}
              >
                <Icon name="sparkles" size={11} /> {ex.title}
              </button>
            ))}
          </div>
          <div className="columns">
            <label>
              Project name <span className="muted small">(optional)</span>
              <input
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Crumb & Co website"
              />
            </label>
            <div>
              <span className="small muted" style={{ display: 'block', marginBottom: 6 }}>
                Time limit
              </span>
              <div className="row-actions" style={{ marginTop: 0 }}>
                <div className="segmented tiny-seg">
                  {TIME_PRESETS.map(([m, text]) => (
                    <button
                      key={m}
                      type="button"
                      className={Number(minutes) === m ? 'active' : ''}
                      onClick={() => setMinutes(String(m))}
                    >
                      {text}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  style={{ width: 76 }}
                  aria-label="Time limit in minutes"
                />
              </div>
            </div>
          </div>

          <label>
            Context &amp; background{' '}
            <button
              type="button"
              className="link small"
              disabled={drafting || (description.trim().length < 10 && goal.trim().length < 10)}
              onClick={() => void draftGoal()}
            >
              <Icon name="bolt" size={12} /> {drafting ? 'Drafting OKR…' : 'Draft structured OKR'}
            </button>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={OKR_EXAMPLE}
              rows={2}
            />
          </label>
          {draftError && <p className="error small">{draftError}</p>}

          <fieldset className="team-picker">
            <legend className="small">
              Custom Team ({team.size ? `${team.size} selected` : 'all agents'})
            </legend>
            <div className="team-options">
              {[...agents.values()].map((a) => (
                <label
                  key={a.id}
                  className={`agent-option${team.has(a.id) ? ' on' : ''}`}
                  title={a.description}
                >
                  <input
                    type="checkbox"
                    checked={team.has(a.id)}
                    onChange={() => toggle(a.id)}
                    className="sr-only"
                  />
                  <Avatar name={a.name} avatar={a.avatar} size={22} />
                  {a.name}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="launchpad-flags">
            <label className="check">
              <input
                type="checkbox"
                checked={keepGoing}
                onChange={(e) => setKeepGoing(e.target.checked)}
              />
              Keep going until goal is met (no budget caps)
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={liveCheck}
                onChange={(e) => setLiveCheck(e.target.checked)}
              />
              Verify deployed site is live before finishing
            </label>
            {slackStatus?.posts && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={slack}
                  onChange={(e) => setSlackChoice(e.target.checked)}
                />
                Post updates to Slack thread
              </label>
            )}
          </div>

          <label>
            Shell environment variables <span className="muted small">(NAME=value per line)</span>
            <textarea
              rows={2}
              className="mono"
              spellCheck={false}
              value={envText}
              onChange={(e) => setEnvText(e.target.value)}
              placeholder={'AWS_PROFILE=gantrix-deploy\nAWS_REGION=us-east-1'}
            />
          </label>
          {env.errors.map((message) => (
            <p key={message} className="error small" role="alert">
              {message}
            </p>
          ))}
        </div>
      )}

      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function ProjectCard({
  p,
  agents,
  selecting,
  selected,
  onToggleSelect,
}: {
  p: TaskListItem;
  agents: Map<string, { name: string; avatar?: string | null }>;
  selecting?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}) {
  const name = (agentId: string | null) => (agentId && agents.get(agentId)?.name) || 'agent';
  const stepAgent = new Map(p.active.map((s) => [s.id, name(s.agentId)]));
  const live = !isTerminal(p.status);
  const busy = ['running', 'planning', 'delegating', 'judging'].includes(p.status);
  const end = p.finishedAt ? Date.parse(p.finishedAt) : Date.now();
  const working = p.active.filter((s) => s.status !== 'queued');
  const queued = p.active.filter((s) => s.status === 'queued');
  return (
    <li
      className={`project${p.pendingApprovals ? ' needs-you' : ''}${busy ? ' busy' : ''}${selecting ? ' selecting' : ''}${selected ? ' selected' : ''}`}
    >
      {busy && (
        <div className="busy-bar" role="status">
          <span className="busy-dot" aria-hidden="true" />
          {working.length
            ? `Working now · ${working.length} task${working.length === 1 ? '' : 's'} running`
            : p.status === 'planning'
              ? 'Planning the work'
              : 'Running'}
        </div>
      )}
      <a
        className="project-link"
        href={`#/projects/${p.id}`}
        aria-current={selected ? 'true' : undefined}
        onClick={(e) => {
          if (selecting && onToggleSelect) {
            e.preventDefault();
            onToggleSelect(p.id);
          }
        }}
      >
        <div className="project-head">
          {selecting && (
            <span className={`select-check${selected ? ' checked' : ''}`} aria-hidden="true">
              {selected && <Icon name="check" size={11} />}
            </span>
          )}
          <StatusPill status={p.status} />
          {!p.approveAll && (
            <span className="pill ask" title="Risky tool calls wait for your approval">
              <Icon name="hand" size={12} />
              asks first
            </span>
          )}
          <span className="muted small push">{ago(p.createdAt)}</span>
        </div>
        <h3 className="project-goal" title={p.goal}>
          {projectTitle(p)}
        </h3>
        <TaskProgress counts={p.stepCounts} stopped={isTerminal(p.status)} />
        {p.team.length > 0 && (
          <ul className="team" aria-label="Agents on this project">
            {p.team.map((t) => (
              <li key={t.agentId}>
                <Avatar
                  name={name(t.agentId)}
                  avatar={agents.get(t.agentId)?.avatar}
                  state={t.state}
                  size={26}
                />
              </li>
            ))}
          </ul>
        )}
        <div className="now" aria-live="off">
          <span className="now-label">{live ? 'Now' : 'Last'}</span>
          {working.length ? (
            <ul>
              {working.slice(0, 3).map((s) => (
                <li key={s.id}>
                  <b>{name(s.agentId)}</b>{' '}
                  {s.status === 'awaiting_approval' ? 'waits for you on' : label(s.status)}{' '}
                  <span className="mono">{s.key}</span>
                </li>
              ))}
              {working.length > 3 && <li className="muted">and {working.length - 3} more</li>}
            </ul>
          ) : queued.length ? (
            <p>
              Up next: <b>{name(queued[0]?.agentId ?? null)}</b> on{' '}
              <span className="mono">{queued[0]?.key}</span>
              {queued.length > 1 ? ` and ${queued.length - 1} more` : ''}
            </p>
          ) : (
            <p>{nowText(p.lastEvent, (id) => stepAgent.get(id) ?? 'An agent')}</p>
          )}
        </div>
        <div className="project-foot muted small">
          <span>
            <Icon name="clock" size={12} /> {duration(end - Date.parse(p.startedAt ?? p.createdAt))}
          </span>
          <span className="num">{p.tokensUsed.toLocaleString()} tokens</span>
        </div>
      </a>
      {p.pendingApprovals > 0 && (
        <a className="needs-you-bar" href={`#/projects/${p.id}`}>
          <Icon name="hand" size={14} />
          {p.pendingApprovals === 1
            ? 'An agent is waiting for you'
            : `${p.pendingApprovals} questions or approvals wait for you`}
        </a>
      )}
    </li>
  );
}

type Filter = 'all' | 'active' | 'you' | 'done';

export type WorkView = 'projects' | 'jobs' | 'agents';

function RunningAgentsBanner() {
  const [running, setRunning] = useState<LiveAgentDto[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      api
        .get<LiveDto>('/api/live')
        .then((d) => live && setRunning(d.agents))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 5_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  if (!running.length) return null;
  return (
    <section className="live-agents-strip" aria-label="Currently running agents">
      <div className="live-agents-strip-head">
        <span className="meeting-live-dot" aria-hidden="true" />
        <strong>Running now ({running.length})</strong>
        <span className="muted small">Live local &amp; cloud executions</span>
        <a href="#/live" className="muted small push">
          Details ↗
        </a>
      </div>
      <div className="live-agents-chips">
        {running.map((a) => (
          <a key={a.id} href={`#/projects/${a.taskId}`} className="live-agent-pill">
            <Avatar name={a.agentName} avatar={a.avatar} state="working" size={20} />
            <b>{a.agentName}</b>
            <span className="muted small">{a.stepTitle ?? a.role}</span>
            <span className={`locality-pill ${a.isLocal ? 'local' : 'cloud'}`}>
              {a.isLocal ? 'Local' : 'Cloud'} · {a.model}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function ProjectsPage({ initialView = 'projects' }: { initialView?: WorkView }) {
  const { data, error, reload } = useLive(
    () => api.get<TaskListItem[]>('/api/tasks?limit=100'),
    '/api/stream',
    [],
  );
  const { data: jobsData, reload: reloadJobs } = useLive(
    () => api.get<JobDto[]>('/api/jobs'),
    '/api/stream',
    [],
  );
  const agents = useAgents();
  const [view, setView] = useState<WorkView>(initialView);
  const [filter, setFilter] = useState<Filter>('all');
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState<'stop' | 'delete' | null>(null);
  const [bulkNotice, setBulkNotice] = useState('');
  const [confirmingJob, setConfirmingJob] = useState<JobDto | null>(null);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !bulkBusy) {
        setSelecting(false);
        setSelectedIds(new Set());
        setConfirmBulkDelete(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selecting, bulkBusy]);

  const all = data ?? [];
  const jobs = jobsData ?? [];
  const active = all.filter((p) => !isTerminal(p.status));
  const you = all.filter((p) => p.pendingApprovals > 0 || p.status === 'needs_attention');
  const done = all.filter((p) => isTerminal(p.status));
  const shown = { all, active, you, done }[filter];

  // Keep selectedIds synced with currently existing tasks.
  const existingIds = new Set(all.map((p) => p.id));
  const selectedProjects = all.filter((p) => selectedIds.has(p.id) && existingIds.has(p.id));
  const selectedActive = selectedProjects.filter((p) => !isTerminal(p.status));
  const allShownSelected = shown.length > 0 && shown.every((p) => selectedIds.has(p.id));

  const toggleSelect = (id: string) => {
    setConfirmBulkDelete(false);
    setBulkNotice('');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllShown = () => {
    setConfirmBulkDelete(false);
    setBulkNotice('');
    if (allShownSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of shown) next.delete(p.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const p of shown) next.add(p.id);
        return next;
      });
    }
  };

  const exitSelection = () => {
    setSelecting(false);
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
    setBulkNotice('');
  };

  const bulkStop = async () => {
    if (!selectedActive.length) return;
    setBulkBusy('stop');
    setBulkNotice('');
    try {
      const results = await Promise.allSettled(
        selectedActive.map((p) => api.post(`/api/tasks/${p.id}/stop`)),
      );
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - ok;
      reload();
      setBulkNotice(
        failed
          ? `Stopped ${ok} project${ok === 1 ? '' : 's'}; ${failed} could not be stopped.`
          : `Stopped ${ok} project${ok === 1 ? '' : 's'}.`,
      );
    } finally {
      setBulkBusy(null);
    }
  };

  const bulkDelete = async () => {
    if (!selectedProjects.length) return;
    setBulkBusy('delete');
    setBulkNotice('');
    setConfirmBulkDelete(false);
    try {
      // Stop any running selected projects first so they can be deleted cleanly.
      if (selectedActive.length > 0) {
        await Promise.allSettled(selectedActive.map((p) => api.post(`/api/tasks/${p.id}/stop`)));
      }
      const remaining = new Set<string>();
      let deletedCount = 0;
      let busyCount = 0;
      await Promise.all(
        selectedProjects.map(async (p) => {
          try {
            await api.del(`/api/tasks/${p.id}`);
            deletedCount++;
          } catch (err) {
            const msg = (err as Error).message;
            if (msg.includes('wait for running tasks') || msg.includes('409')) busyCount++;
            remaining.add(p.id);
          }
        }),
      );
      reload();
      setSelectedIds(remaining);
      if (remaining.size === 0) {
        setSelecting(false);
        setBulkNotice('');
      } else if (busyCount > 0) {
        setBulkNotice(
          `Deleted ${deletedCount}. Stopped ${busyCount} running project${busyCount === 1 ? '' : 's'} — wait a moment for active steps to wind down, then click Delete again.`,
        );
      } else {
        setBulkNotice(
          `Deleted ${deletedCount}; ${remaining.size} project${remaining.size === 1 ? '' : 's'} could not be deleted.`,
        );
      }
    } finally {
      setBulkBusy(null);
    }
  };
  const tabs: [Filter, string, number][] = [
    ['all', 'All', all.length],
    ['active', 'Running', active.length],
    ...(you.length > 0 ? ([['you', 'Needs you', you.length]] as [Filter, string, number][]) : []),
    ['done', 'Done', done.length],
  ];

  return (
    <div className="stack apple-home">
      <header className="apple-hero-head">
        <h1>
          {view === 'jobs'
            ? 'Schedules'
            : view === 'agents'
              ? 'Running Agents'
              : 'What should your team work on?'}
        </h1>
        <div className="segmented apple-mode-pill" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'projects'}
            className={view === 'projects' ? 'active' : ''}
            onClick={() => setView('projects')}
          >
            Projects
          </button>
          <a href="#/meetings" className="seg-link" role="tab" aria-selected={false}>
            Team Chat
          </a>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'jobs'}
            className={view === 'jobs' ? 'active' : ''}
            onClick={() => setView('jobs')}
          >
            Schedules
          </button>
        </div>
      </header>

      {view === 'projects' && <JobFailureBanner jobs={jobs} onReview={setConfirmingJob} />}
      {confirmingJob && (
        <JobFailureConfirmationModal
          job={confirmingJob}
          onClose={() => setConfirmingJob(null)}
          onResolved={() => {
            reloadJobs();
            reload();
          }}
        />
      )}

      <RunningAgentsBanner />

      {view === 'projects' && <NewProject embedded onClose={() => {}} />}

      {view === 'agents' && (
        <>
          <LivePage embedded />
          <SlackAgents />
        </>
      )}
      {view === 'jobs' && (
        <>
          <JobsPanel />
          <PrScanSettings taskId="github-pr-scan" builtIn />
          <p className="muted small">Each run of a schedule creates a project under Home.</p>
        </>
      )}

      {view === 'projects' && (
        <>
          <div className="threads-section-bar">
            <h2>Recent</h2>
            <div className="threads-bar-controls">
              <div className="segmented small-seg" role="tablist" aria-label="Filter projects">
                {tabs.map(([key, text, n]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    className={filter === key ? 'active' : ''}
                    onClick={() => setFilter(key)}
                  >
                    {text} <span className="count num">{n}</span>
                  </button>
                ))}
              </div>
              {shown.length > 0 && (
                <button
                  type="button"
                  className={`ghost small${selecting ? ' active' : ''}`}
                  onClick={() => (selecting ? exitSelection() : setSelecting(true))}
                >
                  {selecting ? 'Done' : 'Select'}
                </button>
              )}
            </div>
          </div>

          {selecting && (
            <section className="bulk-action-bar" aria-label="Bulk project actions">
              <div className="bulk-action-left">
                <button
                  type="button"
                  className="ghost small"
                  disabled={bulkBusy !== null || shown.length === 0}
                  onClick={toggleSelectAllShown}
                >
                  {allShownSelected ? 'Clear' : `Select all (${shown.length})`}
                </button>
                <span className="muted small num">{selectedProjects.length} selected</span>
              </div>

              {confirmBulkDelete ? (
                <div className="bulk-action-right">
                  <span className="small">
                    Delete {selectedProjects.length} project
                    {selectedProjects.length === 1 ? '' : 's'}?
                    {selectedActive.length > 0 ? ' Running ones will stop first.' : ''}
                  </span>
                  <button
                    type="button"
                    className="ghost small"
                    disabled={bulkBusy !== null}
                    onClick={() => setConfirmBulkDelete(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="danger small apple-cta"
                    disabled={bulkBusy !== null}
                    onClick={() => void bulkDelete()}
                  >
                    {bulkBusy === 'delete' ? 'Deleting…' : 'Confirm Delete'}
                  </button>
                </div>
              ) : (
                <div className="bulk-action-right">
                  {selectedActive.length > 0 && (
                    <button
                      type="button"
                      className="ghost small"
                      disabled={bulkBusy !== null}
                      onClick={() => void bulkStop()}
                    >
                      <Icon name="pause" size={13} />{' '}
                      {bulkBusy === 'stop' ? 'Stopping…' : `Stop (${selectedActive.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost danger small"
                    disabled={bulkBusy !== null || selectedProjects.length === 0}
                    onClick={() => setConfirmBulkDelete(true)}
                  >
                    <Icon name="x" size={13} /> Delete
                    {selectedProjects.length > 0 ? ` (${selectedProjects.length})` : ''}
                  </button>
                </div>
              )}
            </section>
          )}

          {bulkNotice && (
            <p className="muted small" role="status">
              {bulkNotice}
            </p>
          )}

          {error && (
            <p className="error" role="alert">
              {error.message}
            </p>
          )}
          {!data && !error && (
            <ul className="projects" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <li key={i} className="project skeleton" />
              ))}
            </ul>
          )}
          {data && !all.length && (
            <section className="card empty">
              <img src="/gant.svg" alt="" width="76" height="62" />
              <h2>Ready for your first thread</h2>
              <p className="muted">
                Type a goal in the launchpad above, or jump into <a href="#/meetings">Team Chat</a>{' '}
                to brainstorm with your agents first.
              </p>
            </section>
          )}
          {data && all.length > 0 && !shown.length && (
            <p className="muted">Nothing in this filter right now.</p>
          )}
          {shown.length > 0 && (
            <ul className="projects">
              {shown.map((p) => (
                <ProjectCard
                  key={p.id}
                  p={p}
                  agents={agents}
                  selecting={selecting}
                  selected={selectedIds.has(p.id)}
                  onToggleSelect={toggleSelect}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
