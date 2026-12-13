import { type ConnectionDto, isTerminal, type StepStatus, type StreamEvent } from '@gantrix/shared';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { FilePreview, previewKind } from '../components/FilePreview.tsx';
import { Icon } from '../components/Icon.tsx';
import { Meeting } from '../components/Meeting.tsx';
import { OwnerChat } from '../components/OwnerChat.tsx';
import {
  DeleteProject,
  KeepGoingSwitch,
  ProjectName,
  SlackSwitch,
} from '../components/ProjectControls.tsx';
import { TaskDialog } from '../components/ProjectTeam.tsx';
import { type AgentState, Avatar, StatusPill } from '../components/ui.tsx';
import { type InspectorTab, WorkspaceInspector } from '../components/WorkspaceInspector.tsx';
import { duration, label, short } from '../format.ts';
import { useAgents, useNow, useTask } from '../hooks.ts';
import { resolveAgentLocality } from '../utils/team-chat.ts';

export function eventText(e: StreamEvent, keys: Map<string, string>): string {
  switch (e.type) {
    case 'task.status':
      return `Project ${label(e.status)}${e.reason ? ` — ${e.reason}` : ''}`;
    case 'plan.created':
      return `Plan v${e.version}: ${e.stepKeys.join(', ')}${e.reason !== 'initial' ? ` — because ${e.reason}` : ''}`;
    case 'step.status':
      return `${e.key} ${label(e.status)}${e.attempt > 1 ? ` (try ${e.attempt})` : ''}`;
    case 'step.tool_call':
      return `${keys.get(e.stepId) ?? 'step'} → ${e.tool} ${e.summary}${e.autoApproved ? ' (no approval needed)' : ''}`;
    case 'approval.requested':
      return e.question
        ? `${keys.get(e.stepId) ?? 'A step'} asks: ${e.question}`
        : `${keys.get(e.stepId) ?? 'A step'} asks to run ${e.tool}`;
    case 'approval.decided':
      return e.answer ? `Answered: ${e.answer}` : e.approved ? 'Approved' : 'Denied';
    case 'goal.judged':
      return `Goal ${e.passed ? 'met' : 'not met'}: ${e.reason}`;
    case 'budget.exceeded':
      return `Budget exceeded (${e.limit}): ${e.detail}`;
    case 'user.message':
      return `You → ${e.stepId ? (keys.get(e.stepId) ?? 'a step') : 'the team'}: ${e.text}`;
    case 'step.edited':
      return `You edited ${e.key}${e.fields.length ? ` (${e.fields.join(', ')})` : ''}${e.rerun ? ' and reran it' : ''}`;
    case 'task.team':
      return e.agentIds ? `Team set to ${e.agentIds.length} agents` : 'Team: every agent';
    case 'delegation.started':
      return `${keys.get(e.stepId) ?? 'A step'} handed “${e.title}” to ${e.agent}`;
    case 'delegation.finished':
      return `${e.agent} ${e.ok ? 'finished' : "couldn't finish"} its sub-task for ${keys.get(e.stepId) ?? 'a step'}`;
    case 'task.updated':
      return `You changed the project's ${e.fields.join(' and ')}`;
    case 'user.message_delivered':
      return `${keys.get(e.stepId) ?? 'A step'} read your note`;
    case 'site.checked':
      return `${e.ok ? 'Live' : 'Not live'}: ${e.url}${e.status ? ` (HTTP ${e.status})` : ''}`;
    case 'step.timed_out':
      return `${e.key} stopped after ${e.minutes} min: its agent's time limit`;
  }
}

export function Files({ taskId, version }: { taskId: string; version: number }) {
  const [files, setFiles] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh when the task changes
  useEffect(() => {
    api.get<{ files: string[] }>(`/api/tasks/${taskId}/files`).then((r) => setFiles(r.files));
  }, [taskId, version]);
  if (!files.length) return <p className="muted">No files yet.</p>;
  return (
    <div className="files">
      <ul>
        {files.map((f) => (
          <li key={f}>
            {f.endsWith('/') || f.endsWith('@') ? (
              <span className="muted mono">{f}</span>
            ) : (
              <button
                type="button"
                className={`link mono ${open === f ? 'active' : ''}`}
                aria-pressed={open === f}
                onClick={() => setOpen(open === f ? null : f)}
              >
                <Icon name={previewKind(f) === 'text' ? 'file' : 'play'} size={12} /> {f}
              </button>
            )}
          </li>
        ))}
      </ul>
      {open && <FilePreview taskId={taskId} path={open} />}
    </div>
  );
}

function LiveDuration({
  createdAt,
  finishedAt,
  active,
}: {
  createdAt: string;
  finishedAt: string | null;
  active: boolean;
}) {
  const now = useNow(1000, active);
  const end = finishedAt ? Date.parse(finishedAt) : now;
  return <>{duration(end - Date.parse(createdAt))}</>;
}

const ACTIVE_STEP: ReadonlySet<StepStatus> = new Set(['running', 'judging']);

function agentStateOf(statuses: StepStatus[]): AgentState {
  if (statuses.some((s) => ACTIVE_STEP.has(s))) return 'working';
  if (statuses.includes('awaiting_approval')) return 'waiting';
  if (statuses.includes('queued')) return 'queued';
  if (statuses.length && statuses.every((s) => s === 'succeeded')) return 'done';
  return 'idle';
}

export function TaskPage({ id }: { id: string }) {
  const { task, events, error, reload } = useTask(id);
  const agents = useAgents();
  const [connections, setConnections] = useState<ConnectionDto[]>([]);
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<ConnectionDto[]>('/api/connections')
      .then(setConnections)
      .catch(() => setConnections([]));
  }, []);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('board');
  const [raw, setRaw] = useState(false);
  const [chatTarget, setChatTarget] = useState('');
  const [chatWith, setChatWith] = useState<'team' | 'owner'>('team');
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [extendError, setExtendError] = useState('');
  // Slow 15s tick for inspector elapsed minutes; live second-by-second clock is isolated in <LiveDuration>.
  const now = useNow(15_000, Boolean(task && !isTerminal(task.status) && inspectorOpen));

  useEffect(() => {
    const onToggle = () => setInspectorOpen((v) => !v);
    window.addEventListener('gantrix:toggle-inspector', onToggle);
    return () => window.removeEventListener('gantrix:toggle-inspector', onToggle);
  }, []);

  if (error) {
    return (
      <div className="ws-main-page">
        <p className="error" role="alert">
          {error.message}
        </p>
      </div>
    );
  }
  if (!task) return <div className="skeleton page-skeleton" aria-busy="true" />;

  const current = task.steps.filter((s) => s.status !== 'superseded');
  const keys = new Map(task.steps.map((s) => [s.id, s.key]));
  const step = task.steps.find((s) => s.id === selectedStep);
  const pending = task.approvals.filter((a) => a.status === 'pending');
  const doneCount = current.filter((s) => s.status === 'succeeded').length;
  const end = task.finishedAt ? Date.parse(task.finishedAt) : now;
  const elapsedMin = task.startedAt
    ? Math.floor((end - Date.parse(task.startedAt) - task.pausedMs) / 60_000)
    : 0;

  const teamIds = task.agentIds?.length
    ? task.agentIds
    : [...new Set(current.flatMap((s) => (s.agentId ? [s.agentId] : [])))];
  const teamMembers = teamIds.flatMap((aid) => {
    const a = agents.get(aid);
    return a ? [a] : [];
  });

  const decide = async (approvalId: string, approved: boolean) => {
    await api.post(`/api/approvals/${approvalId}`, { approved });
    reload();
  };
  const extend = async (add: { minutes?: number; tokens?: number; replans?: number }) => {
    setExtendError('');
    try {
      await api.post(`/api/tasks/${task.id}/extend`, add);
      reload();
    } catch (err) {
      setExtendError((err as Error).message);
    }
  };
  const cancel = async () => {
    if (!confirm('Cancel this project? Running tasks stop; finished work stays in its folder.'))
      return;
    await api.post(`/api/tasks/${task.id}/cancel`);
  };
  const stoppedByYou = task.status === 'needs_attention' && task.error === 'Stopped by you.';
  const control = async (action: 'stop' | 'resume') => {
    setExtendError('');
    try {
      await api.post(`/api/tasks/${task.id}/${action}`);
      reload();
    } catch (err) {
      setExtendError((err as Error).message);
    }
  };
  const message = (stepId: string) => {
    setChatTarget(stepId);
    setChatWith('team');
    document.getElementById('chat-text')?.focus();
  };
  const openFileInInspector = (path: string) => {
    setSelectedFile(path);
    setInspectorTab('files');
    setInspectorOpen(true);
  };
  const handleSlash = (cmd: string): boolean => {
    const clean = cmd.trim().toLowerCase();
    if (clean === '/stop') {
      void control('stop');
      return true;
    }
    if (clean === '/resume') {
      void control('resume');
      return true;
    }
    if (clean === '/board' || clean === '/timeline') {
      setInspectorTab('board');
      setInspectorOpen(true);
      return true;
    }
    if (clean === '/files' || clean === '/diff') {
      setInspectorTab('files');
      setInspectorOpen(true);
      return true;
    }
    if (clean === '/preview') {
      setInspectorTab('preview');
      setInspectorOpen(true);
      return true;
    }
    if (clean === '/team') {
      setInspectorTab('team');
      setInspectorOpen(true);
      return true;
    }
    return false;
  };

  return (
    <div className={`t3-project-workspace${inspectorOpen ? ' with-inspector' : ''}`}>
      <div className="t3-thread-column">
        {/* Compact Sticky Telemetry Header (#8) */}
        <header className="t3-sticky-header">
          <div className="t3-header-top">
            <div className="t3-header-title-wrap">
              <ProjectName task={task} onChange={reload} />
              <StatusPill status={task.status} />
              <span className="muted small mono">
                {doneCount}/{current.length} tasks · {task.tokensUsed.toLocaleString()} tok ·{' '}
                <LiveDuration
                  createdAt={task.createdAt}
                  finishedAt={task.finishedAt}
                  active={!isTerminal(task.status)}
                />
                {!task.budget.keepGoing ? ` / ${task.budget.maxMinutes}m` : ''}
              </span>
            </div>

            <div className="t3-header-actions">
              {!isTerminal(task.status) && (
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => void control('stop')}
                  title="Pause project"
                >
                  <Icon name="pause" size={13} /> Pause
                </button>
              )}
              {stoppedByYou && (
                <button
                  type="button"
                  className="primary small apple-cta"
                  onClick={() => void control('resume')}
                >
                  <Icon name="play" size={12} /> Resume
                </button>
              )}
              <details className="t3-more-menu">
                <summary className="icon-btn" title="Project options" aria-label="Project options">
                  <Icon name="sliders" size={14} />
                </summary>
                <div className="t3-more-popover">
                  <SlackSwitch task={task} onChange={reload} />
                  {(!isTerminal(task.status) || task.status === 'needs_attention') && (
                    <KeepGoingSwitch task={task} onChange={reload} />
                  )}
                  <a href={`#/projects/${task.id}/logs`} className="ws-menu-item">
                    <Icon name="list" size={13} /> Execution Logs
                  </a>
                  {!isTerminal(task.status) && (
                    <button
                      type="button"
                      className="ws-menu-item danger"
                      onClick={() => void cancel()}
                    >
                      <Icon name="stop" size={13} /> Cancel Project
                    </button>
                  )}
                  {isTerminal(task.status) && <DeleteProject task={task} />}
                </div>
              </details>
              <button
                type="button"
                className={`ghost small${inspectorOpen ? ' active' : ''}`}
                onClick={() => setInspectorOpen((v) => !v)}
                title="Toggle right inspector (⌘J)"
              >
                <Icon name="panelRight" size={14} /> Inspector
              </button>
            </div>
          </div>

          {/* Live Team Presence Strip + Chat Mode Tabs */}
          <div className="t3-presence-bar">
            <div className="segmented tiny-seg" role="tablist" aria-label="Conversation view">
              <button
                type="button"
                role="tab"
                aria-selected={chatWith === 'team' && !raw}
                className={chatWith === 'team' && !raw ? 'active' : ''}
                onClick={() => {
                  setChatWith('team');
                  setRaw(false);
                }}
              >
                <Icon name="chat" size={12} /> Team Stream
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chatWith === 'owner'}
                className={chatWith === 'owner' ? 'active' : ''}
                onClick={() => setChatWith('owner')}
              >
                <Icon name="bot" size={12} /> Ask Owner
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chatWith === 'team' && raw}
                className={chatWith === 'team' && raw ? 'active' : ''}
                onClick={() => {
                  setChatWith('team');
                  setRaw(true);
                }}
              >
                <Icon name="list" size={12} /> Raw Events
              </button>
            </div>

            {teamMembers.length > 0 && (
              <div className="t3-presence-avatars">
                {teamMembers.map((a) => {
                  const mine = current.filter((s) => s.agentId === a.id);
                  const st = agentStateOf(mine.map((s) => s.status));
                  const busyStep = mine.find((s) => ACTIVE_STEP.has(s.status));
                  const override = task.agentModels?.[a.id];
                  const loc = resolveAgentLocality(
                    a,
                    override
                      ? { connectionId: override.connectionId ?? '', model: override.model ?? '' }
                      : undefined,
                    connections,
                  );
                  const filtered = agentFilter === a.name;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={`presence-pill${filtered ? ' active' : ''}`}
                      onClick={() => setAgentFilter(filtered ? null : a.name)}
                      title={`${a.name} (${st}) · ${loc.isLocal ? 'Local' : 'Cloud'} (${loc.providerLabel} · ${loc.modelLabel})${busyStep ? ` · ${busyStep.title}` : ''} · Click to filter chat`}
                    >
                      <Avatar name={a.name} avatar={a.avatar} state={st} size={22} />
                      <span className="small">{a.name}</span>
                      <span className={`locality-dot ${loc.locality}`} aria-hidden="true" />
                    </button>
                  );
                })}
                {agentFilter && (
                  <button type="button" className="link small" onClick={() => setAgentFilter(null)}>
                    Clear filter
                  </button>
                )}
              </div>
            )}

            <details className="t3-goal-popover push">
              <summary className="small muted">Goal · {short(task.id)}</summary>
              <div className="t3-goal-card">
                {task.description && <p className="small">{task.description}</p>}
                <p className="small muted" style={{ whiteSpace: 'pre-wrap' }}>
                  {task.goal}
                </p>
                {!task.budget.keepGoing && (
                  <p className="small muted mono">
                    Time {elapsedMin}/{task.budget.maxMinutes}m · Tokens{' '}
                    {task.tokensUsed.toLocaleString()}/{task.budget.maxTokens.toLocaleString()} ·
                    Replans {task.replans}/{task.budget.maxReplans}
                  </p>
                )}
              </div>
            </details>
          </div>

          {task.status === 'needs_attention' && !stoppedByYou && (
            <div className="t3-attention-strip">
              <span className="small">
                <Icon name="alert" size={13} /> <b>Stopped:</b> {task.error ?? 'Budget reached.'}
              </span>
              <button
                type="button"
                className="primary small"
                onClick={() => void extend({ minutes: 30, tokens: 100_000, replans: 2 })}
              >
                +30m &amp; Continue
              </button>
            </div>
          )}
          {task.result && (
            <details className="t3-result-strip">
              <summary className="small">
                <Icon name="check" size={13} /> Final Result
              </summary>
              <pre className="output">{task.result}</pre>
            </details>
          )}
          {(extendError || (task.error && task.status !== 'needs_attention')) && (
            <p className="error small" role="alert">
              {extendError || task.error}
            </p>
          )}
        </header>

        <div className="t3-thread-body" id="chat">
          {chatWith === 'owner' ? (
            <OwnerChat taskId={task.id} />
          ) : raw ? (
            <ol className="activity t3-raw-events">
              {[...events].reverse().map((e) => (
                <li key={e.id} className={`ev ev-${e.type.replace('.', '-')}`}>
                  <time className="num">{new Date(e.at).toLocaleTimeString()}</time>
                  <span>{eventText(e, keys)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <Meeting
              task={task}
              events={events}
              agentNames={agents}
              target={chatTarget}
              onTarget={setChatTarget}
              pendingApprovals={pending}
              onDecideApproval={(aid, ok) => void decide(aid, ok)}
              onReload={reload}
              onOpenFile={openFileInInspector}
              onSlash={handleSlash}
              agentFilter={agentFilter}
            />
          )}
        </div>
      </div>

      {inspectorOpen && (
        <WorkspaceInspector
          task={task}
          events={events}
          agents={agents}
          now={now}
          tab={inspectorTab}
          onTab={setInspectorTab}
          selectedFile={selectedFile}
          onSelectFile={setSelectedFile}
          selectedStep={selectedStep}
          onSelectStep={setSelectedStep}
          onMessage={message}
          onExtend={(add) => void extend(add)}
          onClose={() => setInspectorOpen(false)}
        />
      )}

      {step && (
        <TaskDialog
          key={step.id}
          task={task}
          step={step}
          agents={agents}
          onClose={() => setSelectedStep(null)}
          onMessage={message}
        />
      )}
    </div>
  );
}

export const ProjectPage = TaskPage;
