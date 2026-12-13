import {
  type AgentDto,
  type ConnectionDto,
  projectTitle,
  type TaskDto,
  type TaskListItem,
} from '@gantrix/shared';
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { mentionOptions, mentionQuery } from '../components/Meeting.tsx';
import { ModelCombobox } from '../components/ModelPicker.tsx';
import { Avatar } from '../components/ui.tsx';
import { ago, duration } from '../format.ts';
import { go, useNow } from '../hooks.ts';
import { chatMarkdown } from '../markdown.ts';
import {
  createRoom,
  loadRooms,
  type MeetingMode,
  orderSpeakers,
  type RoomMessage,
  type RoomModelChoice,
  resolveAgentLocality,
  saveRooms,
  splitThinking,
  synthesizeGoalFromRoom,
  type TeamRoom,
} from '../utils/team-chat.ts';

interface ActiveSpeaker {
  agentId: string;
  name: string;
  round: number;
  total: number;
  model: string;
  provider: string;
  isLocal: boolean;
  startedAt: number;
  upNext: string[];
}

function MeetingTimer({ startedAt }: { startedAt: number }) {
  const now = useNow(1000, true);
  return <span className="mono">{duration(Math.max(0, now - startedAt))}</span>;
}

export function MeetingsPage() {
  const [agents, setAgents] = useState<AgentDto[]>([]);
  const [connections, setConnections] = useState<ConnectionDto[]>([]);
  const [projects, setProjects] = useState<TaskListItem[]>([]);
  const [rooms, setRooms] = useState<TeamRoom[]>(() => {
    const saved = loadRooms();
    return saved.length ? saved : [createRoom('Ad-hoc Strategy Chat', [], { mode: 'adhoc' })];
  });
  const [activeId, setActiveId] = useState<string>(() => rooms[0]?.id ?? '');
  const [draft, setDraft] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState<ActiveSpeaker | null>(null);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [editingModelFor, setEditingModelFor] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string }>();
  const [highlight, setHighlight] = useState(0);
  const activeAbort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const room = useMemo(
    () => rooms.find((r) => r.id === activeId) ?? rooms[0] ?? createRoom('Team Room'),
    [rooms, activeId],
  );

  useEffect(() => {
    saveRooms(rooms);
  }, [rooms]);

  useEffect(() => {
    api.get<AgentDto[]>('/api/agents').then(
      (list) => {
        setAgents(list);
        setRooms((prev) =>
          prev.map((r) =>
            r.agentIds.length === 0 && r.messages.length === 0 && list.length > 0
              ? { ...r, agentIds: list.slice(0, Math.min(3, list.length)).map((a) => a.id) }
              : r,
          ),
        );
      },
      (e: Error) => setError(e.message),
    );
    api
      .get<ConnectionDto[]>('/api/connections')
      .then(setConnections)
      .catch(() => setConnections([]));
    api
      .get<TaskListItem[]>('/api/tasks?limit=40')
      .then(setProjects)
      .catch(() => setProjects([]));
    return () => activeAbort.current?.abort();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on new message or streaming chunk
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [room.messages.length, partial, speaking?.name]);

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const pickedAgents = useMemo(
    () => room.agentIds.flatMap((id) => (agentMap.has(id) ? [agentMap.get(id)!] : [])),
    [room.agentIds, agentMap],
  );
  const linkedProject = useMemo(
    () => (room.projectId ? (projects.find((p) => p.id === room.projectId) ?? null) : null),
    [projects, room.projectId],
  );

  const patchRoom = (updater: (r: TeamRoom) => TeamRoom) => {
    setRooms((prev) =>
      prev.map((r) =>
        r.id === room.id ? { ...updater(r), updatedAt: new Date().toISOString() } : r,
      ),
    );
  };

  const newRoom = (mode: MeetingMode = 'adhoc') => {
    const firstProj = mode === 'planned' ? projects[0] : undefined;
    const next = createRoom(
      mode === 'planned'
        ? firstProj
          ? `Planned: ${projectTitle(firstProj).slice(0, 34)}`
          : `Planned Meeting ${rooms.length + 1}`
        : `Ad-hoc Chat ${rooms.length + 1}`,
      agents.slice(0, Math.min(3, agents.length)).map((a) => a.id),
      {
        mode,
        projectId: firstProj?.id ?? null,
        projectTitle: firstProj ? projectTitle(firstProj) : null,
      },
    );
    setRooms((prev) => [next, ...prev]);
    setActiveId(next.id);
    setTarget('');
    setError('');
    setNotice('');
  };

  const deleteRoom = (id: string) => {
    const remaining = rooms.filter((r) => r.id !== id);
    if (!remaining.length) {
      const fresh = createRoom(
        'Ad-hoc Strategy Chat',
        agents.slice(0, Math.min(3, agents.length)).map((a) => a.id),
      );
      setRooms([fresh]);
      setActiveId(fresh.id);
    } else {
      setRooms(remaining);
      if (activeId === id) setActiveId(remaining[0]!.id);
    }
  };

  const toggleAgent = (id: string) => {
    patchRoom((r) => ({
      ...r,
      agentIds: r.agentIds.includes(id) ? r.agentIds.filter((x) => x !== id) : [...r.agentIds, id],
    }));
    if (target === id) setTarget('');
  };

  const removeAgent = (id: string) => {
    patchRoom((r) => {
      const nextChoices = { ...r.modelChoices };
      delete nextChoices[id];
      return {
        ...r,
        agentIds: r.agentIds.filter((x) => x !== id),
        modelChoices: nextChoices,
      };
    });
    if (target === id) setTarget('');
    if (editingModelFor === id) setEditingModelFor(null);
  };

  const setAgentModel = (agentId: string, choice: RoomModelChoice | undefined) => {
    patchRoom((r) => {
      const next = { ...r.modelChoices };
      if (choice && (choice.connectionId || choice.model)) next[agentId] = choice;
      else delete next[agentId];
      return { ...r, modelChoices: next };
    });
  };

  const runRounds = async (
    initialTranscript: RoomMessage[],
    totalRounds: number,
    seedText: string,
    explicitTarget: string,
  ) => {
    if (!pickedAgents.length) return;
    const controller = new AbortController();
    activeAbort.current = controller;
    setBusy(true);
    setError('');
    setNotice('');
    let transcript = [...initialTranscript];
    const peerNames = pickedAgents.map((a) => a.name);

    try {
      for (let round = 1; round <= totalRounds; round++) {
        if (controller.signal.aborted) break;
        const lastMsg = transcript.at(-1);
        const speakers = orderSpeakers(
          pickedAgents,
          round === 1 ? seedText : (lastMsg?.text ?? ''),
          round > 1 ? lastMsg?.speaker : undefined,
          round === 1 ? explicitTarget : '',
        );
        for (let idx = 0; idx < speakers.length; idx++) {
          const agent = speakers[idx]!;
          if (controller.signal.aborted) break;
          const choice = room.modelChoices[agent.id];
          const runtime = resolveAgentLocality(agent, choice, connections);
          const upNext = speakers.slice(idx + 1).map((s) => s.name);
          let activeMeta = {
            model: runtime.modelLabel,
            provider: runtime.providerLabel,
            isLocal: runtime.isLocal,
          };
          setSpeaking({
            agentId: agent.id,
            name: agent.name,
            round,
            total: totalRounds,
            ...activeMeta,
            startedAt: Date.now(),
            upNext,
          });
          setPartial('');
          const response = await fetch('/api/meetings/turn', {
            method: 'POST',
            headers: {
              authorization: `Bearer ${getToken()}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify({
              agentId: agent.id,
              ...(choice
                ? {
                    override: {
                      connectionId: choice.connectionId || null,
                      model: choice.model.trim() || null,
                    },
                  }
                : {}),
              peers: peerNames,
              round,
              mode: room.mode,
              ...(room.mode === 'planned' && room.projectId ? { taskId: room.projectId } : {}),
              history: transcript
                .slice(-40)
                .map((m) => ({ speaker: m.speaker, text: m.text.slice(0, 16000) })),
            }),
            signal: controller.signal,
          });
          if (!response.ok || !response.body) {
            const msg = await response.text().catch(() => '');
            throw new Error(msg || `Turn failed (${response.status})`);
          }
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let text = '';
          let complete = false;
          try {
            for (;;) {
              const chunk = await reader.read();
              if (chunk.done) break;
              buffer += decoder.decode(chunk.value, { stream: true });
              let newline = buffer.indexOf('\n');
              while (newline >= 0) {
                const line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 1);
                if (line.trim()) {
                  const item = JSON.parse(line) as {
                    meta?: { model: string; provider: string; isLocal: boolean };
                    text?: string;
                    error?: string;
                    done?: boolean;
                  };
                  if (item.meta) {
                    activeMeta = item.meta;
                    setSpeaking((cur) => (cur ? { ...cur, ...item.meta } : cur));
                  }
                  if (item.error) throw new Error(item.error);
                  if (item.done) complete = true;
                  if (item.text) {
                    text += item.text;
                    setPartial(text);
                  }
                }
                newline = buffer.indexOf('\n');
              }
            }
          } finally {
            await reader.cancel().catch(() => undefined);
            reader.releaseLock();
          }
          if (!complete || controller.signal.aborted) break;
          const msg: RoomMessage = {
            id: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            speaker: agent.name,
            agentId: agent.id,
            text: text || 'No response.',
            model: activeMeta.model,
            provider: activeMeta.provider,
            isLocal: activeMeta.isLocal,
            round,
            at: new Date().toISOString(),
          };
          transcript = [...transcript, msg];
          patchRoom((r) => ({ ...r, messages: transcript }));
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (activeAbort.current === controller) activeAbort.current = null;
      setBusy(false);
      setSpeaking(null);
      setPartial('');
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (activeAbort.current || !draft.trim() || !pickedAgents.length) return;
    const text = draft.trim();
    const userMsg: RoomMessage = {
      id: `m_${Date.now().toString(36)}`,
      speaker: 'You',
      text,
      at: new Date().toISOString(),
    };
    const nextTranscript = [...room.messages, userMsg];
    const autoTitle =
      room.messages.length === 0 &&
      (room.title.startsWith('Ad-hoc') || room.title.startsWith('Team Room'))
        ? text.slice(0, 44)
        : room.title;
    patchRoom((r) => ({ ...r, title: autoTitle, messages: nextTranscript }));
    setDraft('');
    setMention(undefined);
    await runRounds(nextTranscript, target ? 1 : room.rounds, text, target);
  };

  const continueDiscussion = async () => {
    if (busy || !room.messages.length || !pickedAgents.length) return;
    await runRounds(room.messages, 1, room.messages.at(-1)?.text ?? '', '');
  };

  const sendSummaryToLinkedProject = async () => {
    if (!room.projectId || !room.messages.length || promoting) return;
    setPromoting(true);
    setError('');
    try {
      await api.post(`/api/tasks/${room.projectId}/messages`, {
        text: `Planned meeting summary ("${room.title}"):\n${synthesizeGoalFromRoom(room)}`,
      });
      setNotice('Sent meeting alignment notes straight to the linked project.');
    } catch (e) {
      setError((e as Error).message);
    }
    setPromoting(false);
  };

  const promoteToProject = async () => {
    if (promoting || !pickedAgents.length) return;
    setPromoting(true);
    setError('');
    try {
      const agentModels = Object.fromEntries(
        Object.entries(room.modelChoices)
          .filter(([id]) => room.agentIds.includes(id))
          .map(([id, c]) => [id, { connectionId: c.connectionId || null, model: c.model || null }]),
      );
      const created = await api.post<TaskDto>('/api/tasks', {
        name: room.title.slice(0, 100),
        goal: synthesizeGoalFromRoom(room),
        agentIds: room.agentIds,
        ...(Object.keys(agentModels).length ? { agentModels } : {}),
      });
      go(`/projects/${created.id}`);
    } catch (e) {
      setError((e as Error).message);
      setPromoting(false);
    }
  };

  const mentionChoices = mention ? mentionOptions(pickedAgents, mention.query) : [];

  const pickMention = (agent: AgentDto) => {
    if (!mention) return;
    const end = mention.start + 1 + mention.query.length;
    const insert = `@${agent.name} `;
    const next = draft.slice(0, mention.start) + insert + draft.slice(end);
    setDraft(next);
    setMention(undefined);
    const caret = mention.start + insert.length;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  const onComposerKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionChoices.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setHighlight((h) => (h + step + mentionChoices.length) % mentionChoices.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const a = mentionChoices[highlight];
        if (a) pickMention(a);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(undefined);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(e);
    }
  };

  return (
    <div className="team-room-layout">
      <aside className="room-list-rail" aria-label="Team chat rooms">
        <div className="room-rail-head">
          <h2>Meetings</h2>
          <div className="row-actions" style={{ marginTop: 0, gap: 4 }}>
            <button
              type="button"
              className="ghost small"
              onClick={() => newRoom('adhoc')}
              title="Start a random ad-hoc chat"
            >
              + Ad-hoc
            </button>
            <button
              type="button"
              className="ghost small"
              onClick={() => newRoom('planned')}
              title="Start a planned meeting tied to a project/goal"
            >
              + Planned
            </button>
          </div>
        </div>
        <ul className="room-list">
          {rooms.map((r) => {
            const isLive = busy && r.id === room.id;
            return (
              <li key={r.id} className={`room-list-item${r.id === room.id ? ' active' : ''}`}>
                <button
                  type="button"
                  className="room-select-btn"
                  onClick={() => {
                    setActiveId(r.id);
                    setTarget('');
                    setError('');
                    setNotice('');
                  }}
                >
                  <span className="room-item-top">
                    {isLive && (
                      <span className="ws-status-dot s-running pulse" aria-hidden="true" />
                    )}
                    <span className="room-item-title">{r.title}</span>
                  </span>
                  <span className="muted small">
                    <span className={`mode-tag mode-${r.mode}`}>
                      {r.mode === 'planned' ? 'Planned' : 'Ad-hoc'}
                    </span>{' '}
                    · {r.agentIds.length} agents · {ago(r.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn room-del-btn"
                  aria-label={`Delete ${r.title}`}
                  onClick={() => deleteRoom(r.id)}
                >
                  <Icon name="x" size={12} />
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="room-main">
        <header className="room-header">
          <div className="room-header-left">
            <div className="room-title-row">
              <input
                className="room-title-input"
                value={room.title}
                aria-label="Room title"
                onChange={(e) => patchRoom((r) => ({ ...r, title: e.target.value }))}
              />
              <div className="segmented tiny-seg" role="tablist" aria-label="Meeting mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={room.mode === 'adhoc'}
                  className={room.mode === 'adhoc' ? 'active' : ''}
                  disabled={busy}
                  onClick={() => patchRoom((r) => ({ ...r, mode: 'adhoc' }))}
                  title="Spontaneous chat — no project attached"
                >
                  Ad-hoc
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={room.mode === 'planned'}
                  className={room.mode === 'planned' ? 'active' : ''}
                  disabled={busy}
                  onClick={() =>
                    patchRoom((r) => ({
                      ...r,
                      mode: 'planned',
                      projectId: r.projectId ?? projects[0]?.id ?? null,
                      projectTitle:
                        r.projectTitle ?? (projects[0] ? projectTitle(projects[0]) : null),
                    }))
                  }
                  title="Linked to a larger project/goal — agents read its live status"
                >
                  Planned
                </button>
              </div>
              {room.mode === 'planned' && (
                <select
                  className="compact-select"
                  aria-label="Linked project"
                  value={room.projectId ?? ''}
                  disabled={busy}
                  onChange={(e) => {
                    const p = projects.find((x) => x.id === e.target.value);
                    patchRoom((r) => ({
                      ...r,
                      projectId: p?.id ?? null,
                      projectTitle: p ? projectTitle(p) : null,
                    }));
                  }}
                >
                  <option value="">Pick a project / goal…</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {projectTitle(p)} ({p.status})
                    </option>
                  ))}
                </select>
              )}
              {room.mode === 'planned' && linkedProject && (
                <a
                  href={`#/projects/${linkedProject.id}`}
                  className="muted small"
                  title="Open linked project"
                >
                  Open ↗
                </a>
              )}
            </div>
          </div>
          <div className="room-header-actions">
            {room.messages.length > 0 && (
              <button
                type="button"
                className="ghost small"
                disabled={busy || !pickedAgents.length}
                onClick={() => void continueDiscussion()}
                title="Let the agents react to each other for one more round"
              >
                <Icon name="sparkles" size={14} /> +1 Round
              </button>
            )}
            {room.mode === 'planned' && room.projectId ? (
              <button
                type="button"
                className="primary small apple-cta"
                disabled={busy || promoting || !room.messages.length}
                onClick={() => void sendSummaryToLinkedProject()}
                title="Post meeting alignment notes into the linked project's Team Stream"
              >
                <Icon name="send" size={13} /> Send to Project
              </button>
            ) : (
              <button
                type="button"
                className="primary small apple-cta"
                disabled={busy || promoting || !pickedAgents.length}
                onClick={() => void promoteToProject()}
                title="Convert this room's team, models, and discussion into an executable project"
              >
                <Icon name="play" size={12} /> {promoting ? 'Starting…' : 'Start Project'}
              </button>
            )}
          </div>
        </header>

        {/* Live Meeting In-Progress Indicator */}
        {busy && speaking && (
          <div className="meeting-live-banner" role="status" aria-live="polite">
            <span className="meeting-live-dot" aria-hidden="true" />
            <span className="meeting-live-text">
              <strong>Meeting in progress</strong> · <b>@{speaking.name}</b> is{' '}
              {partial ? 'responding' : 'thinking'}
              <span className="thinking-dots" aria-hidden="true">
                …
              </span>
            </span>
            <span className={`locality-pill ${speaking.isLocal ? 'local' : 'cloud'}`}>
              {speaking.isLocal ? 'Local' : 'Cloud'} · {speaking.provider} · {speaking.model}
            </span>
            <span className="muted small">
              Round {speaking.round}/{speaking.total} ·{' '}
              <MeetingTimer startedAt={speaking.startedAt} />
            </span>
            {speaking.upNext.length > 0 && (
              <span className="muted small hide-sm">
                Up next: {speaking.upNext.map((n) => `@${n}`).join(', ')}
              </span>
            )}
            <button
              type="button"
              className="danger small push"
              onClick={() => activeAbort.current?.abort()}
            >
              <Icon name="stop" size={12} /> Stop
            </button>
          </div>
        )}

        {notice && (
          <div className="meeting-notice-bar small" role="status">
            <Icon name="check" size={13} /> {notice}
          </div>
        )}

        {showRoster && (
          <div className="room-roster-drawer">
            <div className="room-roster-grid">
              {agents.map((a) => {
                const on = room.agentIds.includes(a.id);
                const loc = resolveAgentLocality(a, room.modelChoices[a.id], connections);
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`agent-option${on ? ' on' : ''}`}
                    disabled={busy}
                    onClick={() => toggleAgent(a.id)}
                  >
                    <Avatar name={a.name} avatar={a.avatar} size={22} />
                    <span>{a.name}</span>
                    <span className={`locality-pill ${loc.locality}`}>
                      {loc.isLocal ? 'Local' : 'Cloud'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="room-stream" role="log" aria-live="polite">
          {room.messages.length === 0 && !speaking && (
            <div className="room-empty">
              <div className="room-empty-avatars">
                {pickedAgents.map((a) => (
                  <Avatar key={a.id} name={a.name} avatar={a.avatar} size={40} />
                ))}
              </div>
              <h3>{room.mode === 'planned' ? 'Project meeting' : 'Team conversation'}</h3>
              <p className="muted">
                {room.mode === 'planned'
                  ? 'Your team sees the linked project goal and live status. Use 2R or 3R so agents align together.'
                  : 'Ask a question or @mention a teammate. Click any agent chip below to switch between Local and Cloud models.'}
              </p>
              <div className="chips">
                {[
                  'Review our current plan and call out the biggest risks and quick wins.',
                  '@cto and @designer: align on a lightweight architecture we can ship today.',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chip"
                    onClick={() => setDraft(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {room.messages.map((m) => {
            const agent = m.agentId ? agentMap.get(m.agentId) : undefined;
            const isUser = m.speaker === 'You';
            const { thinking, body } = isUser
              ? { thinking: '', body: m.text }
              : splitThinking(m.text);
            return (
              <article key={m.id} className={`room-msg${isUser ? ' is-user' : ''}`}>
                {isUser ? (
                  <span className="speaker speaker-you" aria-hidden="true">
                    <Icon name="chat" size={15} />
                  </span>
                ) : (
                  <Avatar name={m.speaker} avatar={agent?.avatar ?? null} size={32} />
                )}
                <div className="room-msg-body">
                  <div className="room-msg-head">
                    <strong>{m.speaker}</strong>
                    {m.model && <span className="model-tag mono">{m.model}</span>}
                    {m.isLocal !== undefined && (
                      <span className={`locality-pill ${m.isLocal ? 'local' : 'cloud'}`}>
                        {m.isLocal ? 'Local' : 'Cloud'}
                        {m.provider ? ` · ${m.provider}` : ''}
                      </span>
                    )}
                    {m.round && m.round > 1 && <span className="round-tag">Round {m.round}</span>}
                    <time className="muted small push" dateTime={m.at}>
                      {new Date(m.at).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </time>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Copy message"
                      aria-label="Copy message"
                      onClick={() => void navigator.clipboard?.writeText(m.text)}
                    >
                      <Icon name="copy" size={12} />
                    </button>
                  </div>
                  {thinking && (
                    <details className="thinking-fold">
                      <summary className="small muted">Reasoning</summary>
                      <pre className="output">{thinking}</pre>
                    </details>
                  )}
                  {isUser ? (
                    <p className="room-user-text">{body}</p>
                  ) : (
                    <div
                      className="md"
                      // biome-ignore lint/security/noDangerouslySetInnerHtml: chatMarkdown sanitizes HTML
                      dangerouslySetInnerHTML={{ __html: chatMarkdown(body) }}
                    />
                  )}
                </div>
              </article>
            );
          })}

          {speaking && (
            <article className="room-msg is-streaming">
              <Avatar
                name={speaking.name}
                avatar={agents.find((a) => a.name === speaking.name)?.avatar ?? null}
                state="working"
                size={32}
              />
              <div className="room-msg-body">
                <div className="room-msg-head">
                  <strong>{speaking.name}</strong>
                  <span className={`locality-pill ${speaking.isLocal ? 'local' : 'cloud'}`}>
                    {speaking.isLocal ? 'Local' : 'Cloud'} · {speaking.model}
                  </span>
                  <span className="pill s-running">
                    Round {speaking.round}/{speaking.total} · {partial ? 'responding' : 'thinking…'}
                  </span>
                </div>
                <div
                  className="md"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: chatMarkdown sanitizes HTML
                  dangerouslySetInnerHTML={{
                    __html: chatMarkdown(partial || '_Thinking…_'),
                  }}
                />
              </div>
            </article>
          )}
          <div ref={endRef} />
        </div>

        <footer className="t3-composer-wrap">
          {error && (
            <p role="alert" className="error small">
              {error}
            </p>
          )}

          {/* Inline per-agent model switcher chips with Local/Cloud badges */}
          <div className="composer-agents-bar">
            {pickedAgents.map((a) => {
              const choice = room.modelChoices[a.id];
              const loc = resolveAgentLocality(a, choice, connections);
              const isEditing = editingModelFor === a.id;
              const isSpeakingNow = speaking?.agentId === a.id;
              return (
                <div key={a.id} className="composer-agent-chip-wrap">
                  <div
                    className={`composer-agent-pill${isEditing ? ' active' : ''}${isSpeakingNow ? ' speaking' : ''}`}
                  >
                    <button
                      type="button"
                      className="composer-agent-pill-main"
                      onClick={() => setEditingModelFor(isEditing ? null : a.id)}
                      title={`${a.name} runs on ${loc.isLocal ? 'Local' : 'Cloud'} (${loc.providerLabel} · ${loc.modelLabel}). Click to hot-swap model.`}
                    >
                      <Avatar
                        name={a.name}
                        avatar={a.avatar}
                        state={isSpeakingNow ? 'working' : 'idle'}
                        size={18}
                      />
                      <span>@{a.name}</span>
                      <span className="mono muted">{loc.modelLabel}</span>
                      <span
                        className={`locality-dot ${loc.locality}`}
                        title={loc.isLocal ? 'Local' : 'Cloud'}
                      />
                      <Icon name="chevronDown" size={11} />
                    </button>
                    <button
                      type="button"
                      className="composer-agent-remove"
                      disabled={busy}
                      title={`Remove @${a.name} from call`}
                      aria-label={`Remove @${a.name} from call`}
                      onClick={() => removeAgent(a.id)}
                    >
                      <Icon name="x" size={11} />
                    </button>
                  </div>
                  {isEditing && (
                    <div className="composer-popover">
                      <div className="composer-popover-head">
                        <strong>Model for @{a.name}</strong>
                        <button
                          type="button"
                          className="link small"
                          onClick={() => {
                            setAgentModel(a.id, undefined);
                            setEditingModelFor(null);
                          }}
                        >
                          Reset default
                        </button>
                      </div>
                      <ModelCombobox
                        compact
                        modelServersOnly
                        connectionId={choice?.connectionId ?? a.connectionId ?? ''}
                        model={choice?.model ?? a.model ?? ''}
                        onChange={(v) => setAgentModel(a.id, v)}
                        onClose={() => setEditingModelFor(null)}
                      />
                      <div className="composer-popover-foot">
                        <button
                          type="button"
                          className="ghost danger small"
                          disabled={busy}
                          onClick={() => removeAgent(a.id)}
                        >
                          <Icon name="x" size={12} /> Remove from call
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              className="composer-add-chip"
              onClick={() => setShowRoster((v) => !v)}
            >
              <Icon name="plus" size={12} /> Agents
            </button>
          </div>

          <form className="t3-composer" onSubmit={(e) => void send(e)}>
            <div className="mention-field">
              <textarea
                ref={inputRef}
                rows={2}
                maxLength={16000}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setMention(mentionQuery(e.target.value, e.target.selectionStart));
                  setHighlight(0);
                }}
                onBlur={() => setMention(undefined)}
                onKeyDown={onComposerKey}
                placeholder={
                  room.mode === 'planned'
                    ? 'Discuss the linked project with the team… Type @ to direct a teammate.'
                    : 'Ask the team anything… Type @ to direct a teammate. Agents will discuss across rounds.'
                }
              />
              {mentionChoices.length > 0 && (
                <div className="mention-list" role="listbox" aria-label="Mention teammate">
                  {mentionChoices.map((a, i) => (
                    <div
                      key={a.id}
                      role="option"
                      tabIndex={-1}
                      aria-selected={i === highlight}
                      className={`mention-option${i === highlight ? ' active' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickMention(a);
                      }}
                      onMouseEnter={() => setHighlight(i)}
                    >
                      <Avatar name={a.name} avatar={a.avatar} size={20} />
                      <span>{a.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="t3-composer-bar">
              <div className="t3-composer-left">
                <select
                  className="compact-select"
                  aria-label="Address"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  disabled={busy}
                >
                  <option value="">All picked ({pickedAgents.length})</option>
                  {pickedAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      Only @{a.name}
                    </option>
                  ))}
                </select>
                <div className="segmented tiny-seg" role="tablist" aria-label="Discussion rounds">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="tab"
                      aria-selected={room.rounds === n}
                      className={room.rounds === n ? 'active' : ''}
                      disabled={busy || Boolean(target)}
                      onClick={() => patchRoom((r) => ({ ...r, rounds: n }))}
                      title={`${n} round${n > 1 ? 's' : ''} of agent replies`}
                    >
                      {n}R
                    </button>
                  ))}
                </div>
                {room.messages.length > 0 && (
                  <button
                    type="button"
                    className="ghost small"
                    disabled={busy}
                    onClick={() => patchRoom((r) => ({ ...r, messages: [] }))}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="t3-composer-right">
                {busy ? (
                  <button
                    type="button"
                    className="danger small"
                    onClick={() => activeAbort.current?.abort()}
                  >
                    <Icon name="stop" size={13} /> Stop
                  </button>
                ) : (
                  <button
                    className="primary small"
                    type="submit"
                    disabled={!pickedAgents.length || !draft.trim()}
                  >
                    <Icon name="send" size={13} /> Send
                  </button>
                )}
              </div>
            </div>
          </form>
        </footer>
      </section>
    </div>
  );
}
