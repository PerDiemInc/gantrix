import { type AgentDto, type ConnectionDto, mentionedAgents } from '@gantrix/shared';

export type MeetingMode = 'adhoc' | 'planned';

export interface RoomModelChoice {
  connectionId: string;
  model: string;
}

export interface RoomMessage {
  id: string;
  speaker: string;
  agentId?: string;
  text: string;
  model?: string;
  provider?: string;
  isLocal?: boolean;
  round?: number;
  at: string;
}

export interface TeamRoom {
  id: string;
  title: string;
  mode: MeetingMode;
  projectId?: string | null;
  projectTitle?: string | null;
  agentIds: string[];
  modelChoices: Record<string, RoomModelChoice>;
  rounds: number;
  messages: RoomMessage[];
  updatedAt: string;
}

export interface AgentRuntimeLocality {
  isLocal: boolean;
  locality: 'local' | 'cloud';
  providerLabel: string;
  modelLabel: string;
}

const STORAGE_KEY = 'gantrix.team_rooms.v1';

export function makeRoomId(): string {
  return `room_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createRoom(
  title = 'New Ad-hoc Chat',
  agentIds: string[] = [],
  opts: { mode?: MeetingMode; projectId?: string | null; projectTitle?: string | null } = {},
): TeamRoom {
  return {
    id: makeRoomId(),
    title,
    mode: opts.mode ?? 'adhoc',
    projectId: opts.projectId ?? null,
    projectTitle: opts.projectTitle ?? null,
    agentIds,
    modelChoices: {},
    rounds: 2,
    messages: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadRooms(): TeamRoom[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is TeamRoom =>
          typeof r === 'object' &&
          r !== null &&
          typeof r.id === 'string' &&
          Array.isArray(r.messages),
      )
      .map((r) => ({
        ...r,
        mode: r.mode === 'planned' ? 'planned' : 'adhoc',
      }));
  } catch {
    return [];
  }
}

export function saveRooms(rooms: readonly TeamRoom[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rooms.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

/** Resolves whether an agent will run Locally (Ollama / local server) or in the Cloud. */
export function resolveAgentLocality(
  agent: Pick<AgentDto, 'connectionId' | 'model'>,
  choice: RoomModelChoice | undefined,
  connections: readonly ConnectionDto[],
): AgentRuntimeLocality {
  const connId = choice ? choice.connectionId || null : agent.connectionId;
  const modelLabel = (choice?.model?.trim() || agent.model || 'default').trim();
  if (!connId) {
    return {
      isLocal: true,
      locality: 'local',
      providerLabel: 'Ollama',
      modelLabel,
    };
  }
  const conn = connections.find((c) => c.id === connId);
  if (!conn) {
    return {
      isLocal: true,
      locality: 'local',
      providerLabel: 'Local',
      modelLabel,
    };
  }
  const providerNames: Record<string, string> = {
    ollama: 'Ollama',
    gemini: 'Gemini',
    openai: 'OpenAI',
    anthropic: 'Claude',
    'claude-code': 'Claude CLI',
    codex: 'Codex CLI',
    http: 'HTTP',
  };
  return {
    isLocal: conn.isLocal,
    locality: conn.isLocal ? 'local' : 'cloud',
    providerLabel: providerNames[conn.provider] ?? conn.name,
    modelLabel,
  };
}

/** Splits optional `<think>...</think>` blocks from reasoning models cleanly. */
export function splitThinking(text: string): { thinking: string; body: string } {
  const parts: string[] = [];
  const body = text
    .replace(/<think>([\s\S]*?)<\/think>/g, (_m, inner: string) => {
      const trimmed = inner.trim();
      if (trimmed) parts.push(trimmed);
      return '';
    })
    .trim();
  return { thinking: parts.join('\n\n'), body: body || text };
}

/**
 * Picks which agents should speak in the next turn:
 * - If explicit `@mentions` appear in the latest text, prioritize those mentioned teammates.
 * - Otherwise, return the room's active team (excluding the immediately preceding speaker on
 *   follow-up rounds so agents actually converse with each other).
 */
export function orderSpeakers(
  team: readonly AgentDto[],
  latestText: string,
  previousSpeakerName?: string,
  explicitTargetId?: string,
): AgentDto[] {
  if (explicitTargetId) {
    const only = team.find((a) => a.id === explicitTargetId);
    return only ? [only] : [];
  }
  const tagged = mentionedAgents(latestText, team);
  if (tagged.length > 0) {
    const taggedSet = new Set(tagged.map((a) => a.id));
    const filtered = team.filter((a) => taggedSet.has(a.id));
    if (filtered.length) return filtered;
  }
  if (previousSpeakerName && team.length > 1) {
    const others = team.filter((a) => a.name !== previousSpeakerName);
    if (others.length) return others;
  }
  return [...team];
}

/** Builds a concise project goal summary from a Team Room transcript for "Promote to Project". */
export function synthesizeGoalFromRoom(room: TeamRoom): string {
  const recent = room.messages.slice(-10);
  if (!recent.length) return room.title;
  const userPrompts = recent
    .filter((m) => m.speaker === 'You')
    .map((m) => m.text.trim())
    .slice(-2);
  const agentNotes = recent
    .filter((m) => m.speaker !== 'You')
    .map((m) => `- ${m.speaker}: ${m.text.trim().slice(0, 260).replace(/\s+/g, ' ')}`)
    .slice(-5);
  return [
    userPrompts.length ? `Goal from "${room.title}":\n${userPrompts.join('\n')}` : room.title,
    agentNotes.length ? `\nTeam alignment:\n${agentNotes.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3800);
}
