import {
  type AgentModelChoice,
  EXAMPLES,
  isTerminal,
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
import { JobsPanel } from '../components/JobsPanel.tsx';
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

  return (
    <form
      className={`launchpad-card${embedded ? ' embedded' : ''}`}
      onSubmit={(e) => void submit(e)}
    >
      <div className="launchpad-head">
        <div>
          <h2>{embedded ? 'Start a new multi-agent thread' : 'New project thread'}</h2>
          <p className="muted small">
            Describe what to build or solve. Pick a squad and mix local + remote models, or launch
            straight away.
          </p>
        </div>
        {!embedded && (
          <button type="button" className="ghost small" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      {/* Main Prompt Box */}
      <div className="launchpad-prompt-box">
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="What should the team build, review, or ship? (Press ⌘↵ to start)"
          rows={embedded ? 3 : 4}
          required
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && goal.trim() && !busy) {
              void submit(e);
            }
          }}
        />

        {/* Inline Launchpad Toolbar */}
        <div className="launchpad-toolbar">
          <div className="launchpad-toolbar-left">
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
                aria-selected={askFirst}
                className={askFirst ? 'active' : ''}
                onClick={() => setAskChoice(true)}
                title="Ask before shell, web, MCP, and email tools"
              >
                <Icon name="hand" size={11} /> Ask first
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!askFirst}
                className={!askFirst ? 'active' : ''}
                onClick={() => setAskChoice(false)}
                title="Run tools automatically"
              >
                <Icon name="bolt" size={11} /> Auto
              </button>
            </div>

            <button
              type="button"
              className={`ghost small${showAdvanced ? ' active' : ''}`}
              onClick={() => setShowAdvanced((v) => !v)}
            >
              <Icon name="sliders" size={12} /> Configure
            </button>
          </div>

          <div className="launchpad-toolbar-right">
            <a href="#/meetings" className="button ghost small">
              <Icon name="chat" size={12} /> Team Chat
            </a>
            <button
              type="submit"
              className="primary small"
              disabled={busy || !goal.trim() || env.errors.length > 0}
            >
              <Icon name="play" size={12} /> {busy ? 'Launching…' : 'Launch Thread'}
            </button>
          </div>
        </div>
      </div>

      {/* Team Preset Chips + Selected Agent Model Hot-Swappers */}
      <div className="launchpad-presets">
        <span className="muted small">Squads:</span>
        <button
          type="button"
          className={`chip${team.size === 0 ? ' active-chip' : ''}`}
          onClick={() => setTeam(new Set())}
        >
          Auto (All Agents)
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
                <button
                  type="button"
                  className={`composer-agent-chip${isEditing ? ' active' : ''}`}
                  onClick={() => setEditingModel(isEditing ? null : a.id)}
                >
                  <Avatar name={a.name} avatar={a.avatar} size={16} />
                  <span>@{a.name}</span>
                  <span className="mono muted">{modelLabel}</span>
                  <Icon name="chevronDown" size={11} />
                </button>
                {isEditing && (
                  <div className="composer-popover">
                    <div className="composer-popover-head">
                      <strong>Model for @{a.name}</strong>
                      <button
                        type="button"
                        className="link small"
                        onClick={() => {
                          const { [a.id]: _, ...rest } = models;
                          setModels(rest);
                          setEditingModel(null);
                        }}
                      >
                        Reset
                      </button>
                    </div>
                    <ModelCombobox
                      compact
                      connectionId={(choice ? choice.connectionId : a.connectionId) ?? ''}
                      model={(choice ? choice.model : a.model) ?? ''}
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

      {/* Collapsible Advanced Configuration */}
      {showAdvanced && (
        <div className="launchpad-advanced stack">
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
}: {
  p: TaskListItem;
  agents: Map<string, { name: string; avatar?: string | null }>;
}) {
  const name = (agentId: string | null) => (agentId && agents.get(agentId)?.name) || 'agent';
  const stepAgent = new Map(p.active.map((s) => [s.id, name(s.agentId)]));
  const live = !isTerminal(p.status);
  const busy = ['running', 'planning', 'delegating', 'judging'].includes(p.status);
  const end = p.finishedAt ? Date.parse(p.finishedAt) : Date.now();
  const working = p.active.filter((s) => s.status !== 'queued');
  const queued = p.active.filter((s) => s.status === 'queued');
  return (
    <li className={`project${p.pendingApprovals ? ' needs-you' : ''}${busy ? ' busy' : ''}`}>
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
      <a className="project-link" href={`#/projects/${p.id}`}>
        <div className="project-head">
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
  const { data, error } = useLive(
    () => api.get<TaskListItem[]>('/api/tasks?limit=100'),
    '/api/stream',
    [],
  );
  const agents = useAgents();
  const [view, setView] = useState<WorkView>(initialView);
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  const all = data ?? [];
  const active = all.filter((p) => !isTerminal(p.status));
  const you = all.filter((p) => p.pendingApprovals > 0 || p.status === 'needs_attention');
  const done = all.filter((p) => isTerminal(p.status));
  const shown = { all, active, you, done }[filter];
  const tabs: [Filter, string, number][] = [
    ['all', 'All', all.length],
    ['active', 'Running', active.length],
    ['you', 'Needs you', you.length],
    ['done', 'Finished', done.length],
  ];

  return (
    <div className="stack">
      <header className="page-head launchpad-page-head">
        <div>
          <h1>
            {view === 'jobs'
              ? 'Scheduled / Cron'
              : view === 'agents'
                ? 'Running Agents'
                : 'Launchpad'}
          </h1>
          <p className="muted">
            {view === 'jobs'
              ? 'Repeatable multi-agent workflows and scheduled repository checks.'
              : view === 'agents'
                ? 'Live local and cloud agent executions across your workspace.'
                : 'Orchestrate your team of agents across local Ollama, Gemini, ChatGPT, and Claude.'}
          </p>
        </div>
        {view !== 'projects' && (
          <button type="button" className="ghost small" onClick={() => setView('projects')}>
            <Icon name="layers" size={14} /> Back to Launchpad
          </button>
        )}
      </header>

      {/* 3 First-Class Modes: Planned Project/Meeting · Ad-hoc Chat · Scheduled/Cron */}
      <section className="mode-cards" aria-label="Workspace modes">
        <button
          type="button"
          className={`mode-card${view === 'projects' ? ' active' : ''}`}
          onClick={() => setView('projects')}
        >
          <div className="mode-card-top">
            <span className="mode-icon mode-planned" aria-hidden="true">
              <Icon name="layers" size={15} />
            </span>
            <strong>Planned Project &amp; Meeting</strong>
            <span className="mode-tag mode-planned push">Goal</span>
          </div>
          <p className="muted small">
            Break a goal into a Gantt plan, execute with agents, and hold project-linked meetings.
          </p>
        </button>
        <a href="#/meetings" className="mode-card">
          <div className="mode-card-top">
            <span className="mode-icon mode-adhoc" aria-hidden="true">
              <Icon name="chat" size={15} />
            </span>
            <strong>Ad-hoc Team Chat</strong>
            <span className="mode-tag mode-adhoc push">Live</span>
          </div>
          <p className="muted small">
            Spin up a spontaneous multi-agent room where agents debate across local &amp; cloud
            models.
          </p>
        </a>
        <button
          type="button"
          className={`mode-card${view === 'jobs' ? ' active' : ''}`}
          onClick={() => setView('jobs')}
        >
          <div className="mode-card-top">
            <span className="mode-icon mode-cron" aria-hidden="true">
              <Icon name="clock" size={15} />
            </span>
            <strong>Scheduled / Cron</strong>
            <span className="mode-tag mode-cron push">Cron</span>
          </div>
          <p className="muted small">
            Save repeatable ordered agent workflows that run automatically on a cron schedule.
          </p>
        </button>
      </section>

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
          <p className="muted small">Each run of a job creates a thread under Launchpad.</p>
        </>
      )}

      {view === 'projects' && (
        <>
          <div className="threads-section-bar">
            <h2>Recent Threads</h2>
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
          </div>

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
                <ProjectCard key={p.id} p={p} agents={agents} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
