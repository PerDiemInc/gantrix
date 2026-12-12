import {
  type AgentDto,
  type AgentModelChoice,
  type ApprovalDto,
  isTerminal,
  mentionedAgents,
  type StreamEvent,
  type TaskDetailDto,
} from '@gantrix/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { label } from '../format.ts';
import { chatMarkdown } from '../markdown.ts';
import { parseToolCall } from '../utils/tool-format.ts';
import { Icon, type IconName } from './Icon.tsx';
import { ModelCombobox } from './ModelPicker.tsx';
import { QuestionCard } from './QuestionCard.tsx';
import { Avatar } from './ui.tsx';

type Speaker = 'planner' | 'agent' | 'judge' | 'you' | 'system';

interface Line {
  id: number;
  at: string;
  speaker: Speaker;
  /** Shown above the text: the agent's name, "Planner", "Judge", "You". */
  name: string;
  text: string;
  /** Tool calls and receipts: shown smaller, as asides. */
  aside?: boolean;
  /** The tool an aside called, for the summary of a run of them. */
  tool?: string;
}

/** A run of asides in a row folds into one line; everything else stays a line of its own. */
export type ChatItem = { kind: 'line'; line: Line } | { kind: 'asides'; id: number; lines: Line[] };

export function groupAsides(lines: Line[]): ChatItem[] {
  const items: ChatItem[] = [];
  for (const line of lines) {
    const last = items.at(-1);
    if (line.aside && last?.kind === 'asides') last.lines.push(line);
    else if (line.aside) items.push({ kind: 'asides', id: line.id, lines: [line] });
    else items.push({ kind: 'line', line });
  }
  return items;
}

/** "8 tool calls · read_file ×6, list_files ×2" */
export function asideSummary(lines: Line[]): string {
  const counts = new Map<string, number>();
  for (const l of lines) if (l.tool) counts.set(l.tool, (counts.get(l.tool) ?? 0) + 1);
  const calls = [...counts.values()].reduce((a, b) => a + b, 0);
  const tools = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => (n > 1 ? `${t} ×${n}` : t))
    .join(', ');
  const notes = lines.length - calls;
  return [
    calls ? `${calls} tool call${calls > 1 ? 's' : ''}${tools ? ` · ${tools}` : ''}` : '',
    notes ? `${notes} note${notes > 1 ? 's' : ''} read` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const clip = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** The task's events as a conversation between the planner, the agents, the judge and you. */
export function meetingLines(
  events: StreamEvent[],
  task: TaskDetailDto,
  agentNames: Map<string, { name: string }>,
): Line[] {
  const steps = new Map(task.steps.map((s) => [s.id, s]));
  const plans = new Map(task.plans.map((p) => [p.version, p]));
  const who = (stepId: string) => {
    const s = steps.get(stepId);
    return (s?.agentId && agentNames.get(s.agentId)?.name) || 'agent';
  };
  const lines: Line[] = [];
  const say = (
    e: StreamEvent,
    speaker: Speaker,
    name: string,
    text: string,
    aside = false,
    tool?: string,
  ) =>
    lines.push({
      id: e.id,
      at: e.at,
      speaker,
      name,
      text,
      ...(aside ? { aside } : {}),
      ...(tool ? { tool } : {}),
    });

  for (const e of events) {
    switch (e.type) {
      case 'task.status':
        if (e.status === 'planning' && e.reason)
          say(e, 'planner', 'Planner', `Replanning: ${e.reason}.`);
        else if (isTerminal(e.status)) {
          say(
            e,
            'system',
            'Gantrix',
            `Project ${label(e.status)}${e.reason ? `: ${e.reason.replace(/\.$/, '')}` : ''}.`,
          );
        }
        break;
      case 'plan.created': {
        const plan = plans.get(e.version);
        const list = e.stepKeys
          .map((k) => {
            const s = task.steps.find((x) => x.key === k && x.planVersion === e.version);
            const agent = s?.agentId ? agentNames.get(s.agentId)?.name : undefined;
            return `${k}${agent ? ` (${agent})` : ''}`;
          })
          .join(', ');
        say(
          e,
          'planner',
          'Planner',
          `Plan v${e.version}: ${list}.${plan?.reason || e.reason ? ` ${plan?.reason || e.reason}` : ''}`,
        );
        break;
      }
      case 'step.status': {
        const s = steps.get(e.stepId);
        const title = s?.title ?? e.key;
        if (e.status === 'running') {
          say(
            e,
            'agent',
            who(e.stepId),
            e.attempt > 1
              ? `Trying "${title}" again (attempt ${e.attempt}).`
              : `Starting "${title}".`,
          );
        } else if (e.status === 'judging') {
          const out =
            s && s.attempt === e.attempt && s.output
              ? clip(s.output)
              : 'Finished; over to the judge.';
          say(e, 'agent', who(e.stepId), out);
        } else if (e.status === 'succeeded') {
          say(
            e,
            'judge',
            'Judge',
            `Passed ${e.key}${s?.judgeReason && s.attempt === e.attempt ? `: ${s.judgeReason}` : ''}`,
          );
        } else if (e.status === 'failed') {
          say(
            e,
            'judge',
            'Judge',
            `Failed ${e.key}${s?.judgeReason || s?.error ? `: ${s?.judgeReason || s?.error}` : ''}`,
          );
        }
        break;
      }
      case 'step.tool_call':
        say(e, 'agent', who(e.stepId), `${e.tool} ${clip(e.summary, 180)}`, true, e.tool);
        break;
      case 'approval.requested':
        say(
          e,
          'agent',
          who(e.stepId),
          e.question ? `Question for you: ${e.question}` : `I need your OK to run ${e.tool}.`,
        );
        break;
      case 'approval.decided':
        say(e, 'you', 'You', e.answer ? e.answer : e.approved ? 'Approved.' : 'Skipped or denied.');
        break;
      case 'goal.judged':
        say(e, 'judge', 'Judge', `Goal ${e.passed ? 'met' : 'not met yet'}: ${e.reason}`);
        break;
      case 'budget.exceeded':
        say(e, 'system', 'Gantrix', `Budget exceeded (${e.limit}): ${e.detail}`);
        break;
      case 'user.message': {
        const tagged = mentionedAgents(e.text, [...agentNames.values()]).map((a) => a.name);
        const to = e.stepId ? who(e.stepId) : tagged.length ? tagged.join(', ') : 'everyone';
        say(e, 'you', `You to ${to}`, e.text);
        break;
      }
      case 'step.edited': {
        const what = e.fields.length ? `changed ${e.fields.join(', ')} of` : 'touched';
        say(
          e,
          'you',
          'You',
          `${e.rerun ? 'Reran' : 'Edited'} ${e.key}${e.fields.length ? ` (${what} it)` : ''}.`,
        );
        break;
      }
      case 'task.team':
        say(
          e,
          'you',
          'You',
          e.agentIds
            ? `Changed the team to ${e.agentIds.length} agents.`
            : 'Opened the project to every agent.',
        );
        break;
      case 'user.message_delivered':
        say(e, 'agent', who(e.stepId), 'Read your note.', true);
        break;
    }
  }
  return lines;
}

const OPEN_STEP = new Set([
  'pending',
  'queued',
  'running',
  'judging',
  'awaiting_approval',
  'delegating',
]);

/** The "@partial" being typed just before the caret, or undefined when there is none. */
export function mentionQuery(
  text: string,
  caret: number,
): { start: number; query: string } | undefined {
  const match = /(?:^|[^\p{L}\p{N}_.])@([^@\n]{0,40})$/u.exec(text.slice(0, caret));
  if (!match) return undefined;
  const query = match[1] ?? '';
  return { start: caret - query.length - 1, query };
}

/** The project's agents whose name starts with what was typed after "@". */
export function mentionOptions<A extends { name: string }>(team: readonly A[], query: string): A[] {
  const q = query.toLowerCase();
  return team.filter((a) => a.name.toLowerCase().startsWith(q)).slice(0, 8);
}

type TeamMember = Pick<AgentDto, 'id' | 'name'> & {
  avatar?: string | null;
  model?: string | null;
  connectionId?: string | null;
};

function ToolCallRow({
  line,
  onOpenFile,
}: {
  line: Line;
  onOpenFile?: ((path: string) => void) | undefined;
}) {
  if (!line.tool) {
    return (
      <div className="tool-card tool-note">
        <Icon name="check" size={12} />
        <span className="muted small">
          <b>{line.name}</b> {line.text}
        </span>
      </div>
    );
  }
  const parsed = parseToolCall(line.tool, line.text);
  if (parsed.kind === 'shell') {
    return (
      <div className="tool-card tool-shell">
        <div className="tool-card-head">
          <Icon name="terminal" size={12} />
          <span className="small">
            <b>{line.name}</b> · shell
          </span>
        </div>
        <pre className="tool-shell-cmd mono">$ {parsed.command}</pre>
      </div>
    );
  }
  if (parsed.kind === 'write') {
    return (
      <div className="tool-card tool-write">
        <Icon name="code" size={12} />
        <span className="small">
          <b>{line.name}</b> wrote <code className="mono">{parsed.filePath ?? parsed.detail}</code>
        </span>
        {parsed.filePath && onOpenFile && (
          <button
            type="button"
            className="link small push"
            onClick={() => onOpenFile(parsed.filePath!)}
          >
            Inspect →
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="tool-card tool-generic">
      <Icon
        name={parsed.kind === 'web' ? 'globe' : parsed.kind === 'deploy' ? 'play' : 'file'}
        size={12}
      />
      <span className="small muted">
        <b>{line.name}</b> · {parsed.headline}
      </span>
      {parsed.filePath && onOpenFile && (
        <button
          type="button"
          className="link small push"
          onClick={() => onOpenFile(parsed.filePath!)}
        >
          Open
        </button>
      )}
    </div>
  );
}

function Composer({
  task,
  agentNames,
  to,
  setTo,
  onReload,
  onSlash,
}: {
  task: TaskDetailDto;
  agentNames: Map<
    string,
    { name: string; avatar?: string | null; model?: string | null; connectionId?: string | null }
  >;
  to: string;
  setTo: (stepId: string) => void;
  onReload?: (() => void) | undefined;
  onSlash?: ((cmd: string) => boolean) | undefined;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string }>();
  const [highlight, setHighlight] = useState(0);
  const [editingModelFor, setEditingModelFor] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const open = task.steps.filter((s) => OPEN_STEP.has(s.status));
  const team: TeamMember[] = [...agentNames.entries()]
    .filter(([id]) => !task.agentIds?.length || task.agentIds.includes(id))
    .map(([id, a]) => ({ id, ...a }));
  const options = mention ? mentionOptions(team, mention.query) : [];
  const tagged = to ? [] : mentionedAgents(text, team);
  const taggedSteps = tagged.length === 1 ? open.filter((s) => s.agentId === tagged[0]?.id) : [];
  const route = !tagged.length
    ? ''
    : taggedSteps.length === 1
      ? `Goes to ${tagged[0]?.name} on ${taggedSteps[0]?.key}.`
      : `Planner routes this to ${tagged.map((a) => a.name).join(', ')}.`;

  const updateProjectModel = async (agentId: string, choice: AgentModelChoice | null) => {
    setError('');
    try {
      const next: Record<string, AgentModelChoice> = { ...(task.agentModels ?? {}) };
      if (choice && (choice.connectionId || choice.model)) next[agentId] = choice;
      else delete next[agentId];
      await api.patch(`/api/tasks/${task.id}`, {
        agentModels: Object.keys(next).length ? next : null,
      });
      onReload?.();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleApproveMode = async (approveAll: boolean) => {
    setError('');
    try {
      await api.patch(`/api/tasks/${task.id}`, { approveAll });
      onReload?.();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (isTerminal(task.status)) {
    return (
      <p className="muted small composer-closed">
        {task.status === 'needs_attention'
          ? 'Project is paused. Resume or extend budget to continue.'
          : 'This project has finished. Start a new thread from the sidebar.'}
      </p>
    );
  }

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('/') && onSlash?.(trimmed)) {
      setText('');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/tasks/${task.id}/messages`, {
        text: trimmed,
        ...(to ? { stepId: to } : {}),
      });
      setText('');
      setMention(undefined);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const track = (value: string, caret: number) => {
    setText(value);
    setMention(mentionQuery(value, caret));
    setHighlight(0);
  };

  const pick = (agent: TeamMember) => {
    if (!mention) return;
    const end = mention.start + 1 + mention.query.length;
    const insert = `@${agent.name} `;
    const next = text.slice(0, mention.start) + insert + text.slice(end);
    setText(next);
    setMention(undefined);
    const caret = mention.start + insert.length;
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setHighlight((h) => (h + step + options.length) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const agent = options[highlight];
        if (agent) pick(agent);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(undefined);
        return;
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(e);
  };

  return (
    <div className="t3-composer-wrap">
      {team.length > 0 && (
        <div className="composer-agents-bar">
          {team.slice(0, 8).map((a) => {
            const override = task.agentModels?.[a.id];
            const modelLabel = override?.model || a.model || 'default';
            const editing = editingModelFor === a.id;
            return (
              <div key={a.id} className="composer-agent-chip-wrap">
                <button
                  type="button"
                  className={`composer-agent-chip${editing ? ' active' : ''}`}
                  onClick={() => setEditingModelFor(editing ? null : a.id)}
                  title={`Click to hot-swap ${a.name}'s model for this project`}
                >
                  <Avatar name={a.name} avatar={a.avatar ?? null} size={16} />
                  <span>@{a.name}</span>
                  <span className="mono muted">{modelLabel}</span>
                  <Icon name="chevronDown" size={11} />
                </button>
                {editing && (
                  <div className="composer-popover">
                    <div className="composer-popover-head">
                      <strong>Swap model for @{a.name}</strong>
                      <button
                        type="button"
                        className="link small"
                        onClick={() => {
                          void updateProjectModel(a.id, null);
                          setEditingModelFor(null);
                        }}
                      >
                        Use agent default
                      </button>
                    </div>
                    <ModelCombobox
                      compact
                      connectionId={(override ? override.connectionId : a.connectionId) ?? ''}
                      model={(override ? override.model : a.model) ?? ''}
                      onChange={(v) => {
                        void updateProjectModel(a.id, {
                          connectionId: v.connectionId || null,
                          model: v.model || null,
                        });
                        setEditingModelFor(null);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <form className="t3-composer" onSubmit={(e) => void send(e)}>
        <div className="mention-field">
          <textarea
            id="chat-text"
            ref={input}
            rows={2}
            value={text}
            onChange={(e) => track(e.target.value, e.target.selectionStart)}
            onBlur={() => setMention(undefined)}
            placeholder={
              to
                ? 'Steer this agent before its next turn…'
                : 'Steer the team, tag @agent, or use /board /files /preview /stop…'
            }
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls="chat-mentions"
            aria-autocomplete="list"
            aria-activedescendant={options.length ? `chat-mention-${highlight}` : undefined}
            onKeyDown={onKeyDown}
          />
          {options.length > 0 && (
            <div id="chat-mentions" className="mention-list" role="listbox" aria-label="Agents">
              {options.map((a, i) => (
                <div
                  key={a.id}
                  id={`chat-mention-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === highlight}
                  className={`mention-option${i === highlight ? ' active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(a);
                  }}
                  onMouseEnter={() => setHighlight(i)}
                >
                  <Avatar name={a.name} avatar={a.avatar ?? null} size={20} />
                  {a.name}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="t3-composer-bar">
          <div className="t3-composer-left">
            <select
              id="chat-to"
              className="compact-select"
              aria-label="Send to"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            >
              <option value="">Everyone (team replan)</option>
              {open.map((s) => (
                <option key={s.id} value={s.id}>
                  @{(s.agentId && agentNames.get(s.agentId)?.name) || 'agent'} · {s.key}
                </option>
              ))}
            </select>

            <div
              className="segmented tiny-seg"
              role="tablist"
              aria-label="Execution permission mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!task.approveAll}
                className={!task.approveAll ? 'active' : ''}
                onClick={() => void toggleApproveMode(false)}
                title="Ask before running risky tools (shell, web, MCP, email)"
              >
                <Icon name="hand" size={11} /> Ask
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={task.approveAll}
                className={task.approveAll ? 'active' : ''}
                onClick={() => void toggleApproveMode(true)}
                title="Auto-approve tools for autonomous execution"
              >
                <Icon name="bolt" size={11} /> Auto
              </button>
            </div>
            {route && <span className="muted small">{route}</span>}
          </div>

          <div className="t3-composer-right">
            <span className="muted small hide-sm">⌘↵</span>
            <button type="submit" className="primary small" disabled={busy || !text.trim()}>
              <Icon name="send" size={13} /> {busy ? 'Sending…' : 'Send'}
            </button>
          </div>
        </div>
        {error && <p className="error small">{error}</p>}
      </form>
    </div>
  );
}

const SPEAKER_ICON: Record<Exclude<Speaker, 'agent'>, IconName> = {
  planner: 'list',
  judge: 'gavel',
  you: 'chat',
  system: 'dot',
};

export function Meeting({
  task,
  events,
  agentNames,
  target,
  onTarget,
  pendingApprovals = [],
  onDecideApproval,
  onReload,
  onOpenFile,
  onSlash,
  agentFilter,
}: {
  task: TaskDetailDto;
  events: StreamEvent[];
  agentNames: Map<
    string,
    { name: string; avatar?: string | null; model?: string | null; connectionId?: string | null }
  >;
  target: string;
  onTarget: (stepId: string) => void;
  pendingApprovals?: ApprovalDto[];
  onDecideApproval?: (approvalId: string, approved: boolean) => void;
  onReload?: () => void;
  onOpenFile?: (path: string) => void;
  onSlash?: (cmd: string) => boolean;
  agentFilter?: string | null;
}) {
  const allLines = meetingLines(events, task, agentNames);
  const lines = agentFilter
    ? allLines.filter(
        (l) => l.name === agentFilter || l.speaker === 'you' || l.speaker === 'system',
      )
    : allLines;
  const keys = new Map(task.steps.map((s) => [s.id, s.key]));
  const avatarOf = new Map([...agentNames.values()].map((a) => [a.name, a.avatar ?? null]));
  const end = useRef<HTMLLIElement>(null);

  // Keyboard shortcut: Cmd+Enter approves the first pending tool approval when not typing
  useEffect(() => {
    const firstTool = pendingApprovals.find((a) => a.tool !== 'ask_user');
    if (!firstTool || !onDecideApproval) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onDecideApproval(firstTool.id, true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onDecideApproval(firstTool.id, false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingApprovals, onDecideApproval]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when a line or approval arrives
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [lines.length, pendingApprovals.length]);

  return (
    <div className="meeting">
      <ol className="meeting-lines" aria-live="polite" aria-relevant="additions">
        {groupAsides(lines).map((item) => {
          if (item.kind === 'asides' && item.lines.length > 1) {
            return (
              <li key={`a${item.id}`} className="line aside">
                <span aria-hidden="true" />
                <details className="asides-card">
                  <summary>
                    <Icon name="terminal" size={12} />
                    <span>{asideSummary(item.lines)}</span>
                  </summary>
                  <div className="asides-body">
                    {item.lines.map((l) => (
                      <ToolCallRow key={l.id} line={l} onOpenFile={onOpenFile} />
                    ))}
                  </div>
                </details>
              </li>
            );
          }
          const l = item.kind === 'line' ? item.line : item.lines[0];
          if (!l) return null;
          if (l.aside) {
            return (
              <li key={l.id} className="line aside">
                <span aria-hidden="true" />
                <ToolCallRow line={l} onOpenFile={onOpenFile} />
              </li>
            );
          }
          const at = new Date(l.at);
          return (
            <li key={l.id} className={`line line-${l.speaker}`}>
              {l.speaker === 'agent' ? (
                <Avatar name={l.name} avatar={avatarOf.get(l.name)} size={30} />
              ) : (
                <span className={`speaker speaker-${l.speaker}`} aria-hidden="true">
                  <Icon name={SPEAKER_ICON[l.speaker]} size={15} />
                </span>
              )}
              <div className="bubble">
                <div className="line-head">
                  <b>{l.name}</b>
                  <time className="muted small" dateTime={l.at} title={at.toLocaleString()}>
                    {at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </time>
                </div>
                {l.speaker === 'you' ? (
                  <p>{l.text}</p>
                ) : (
                  <div
                    className="md"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: chatMarkdown escapes raw HTML and only links http(s)/mailto
                    dangerouslySetInnerHTML={{ __html: chatMarkdown(l.text) }}
                  />
                )}
              </div>
            </li>
          );
        })}

        {pendingApprovals.map((a) => {
          const st = task.steps.find((x) => x.id === a.stepId);
          const who = `${(st?.agentId && agentNames.get(st.agentId)?.name) || 'An agent'} · ${keys.get(a.stepId) ?? 'task'}`;
          return (
            <li key={`ap-${a.id}`} className="line line-inline-approval">
              {a.tool === 'ask_user' ? (
                <QuestionCard
                  id={a.id}
                  taskId={task.id}
                  stepId={a.stepId}
                  who={who}
                  args={a.args}
                  onDone={() => onReload?.()}
                />
              ) : (
                <section className="inline-approval-card" aria-label="Tool approval required">
                  <div className="inline-approval-head">
                    <Icon name="hand" size={14} />
                    <strong>{who}</strong> wants to run <code className="mono">{a.tool}</code>
                  </div>
                  <pre className="tool-shell-cmd mono">{JSON.stringify(a.args, null, 2)}</pre>
                  <div className="inline-approval-actions">
                    <button
                      type="button"
                      className="primary small"
                      onClick={() => onDecideApproval?.(a.id, true)}
                    >
                      <Icon name="check" size={13} /> Approve <kbd className="kbd">⌘↵</kbd>
                    </button>
                    <button
                      type="button"
                      className="ghost danger small"
                      onClick={() => onDecideApproval?.(a.id, false)}
                    >
                      <Icon name="x" size={13} /> Deny <kbd className="kbd">Esc</kbd>
                    </button>
                  </div>
                </section>
              )}
            </li>
          );
        })}

        <li ref={end} className="line-end" />
      </ol>
      <Composer
        task={task}
        agentNames={agentNames}
        to={target}
        setTo={onTarget}
        onReload={onReload}
        onSlash={onSlash}
      />
    </div>
  );
}
