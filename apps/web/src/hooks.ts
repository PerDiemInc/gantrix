import type { AgentDto, StreamEvent, TaskDetailDto } from '@gantrix/shared';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, subscribe } from './api.ts';
import {
  patchTaskFromEvent,
  shouldRefetchTask,
  shouldRefetchTaskList,
} from './utils/stream-patch.ts';

/** What the New menu can create. */
export const NEW_KINDS = ['project', 'job', 'agent'] as const;
export type NewKind = (typeof NEW_KINDS)[number];

export type Route =
  | { page: 'projects' }
  | { page: 'jobs' }
  | { page: 'meetings' }
  | { page: 'connect'; kind: 'slack' }
  | { page: 'new'; kind: NewKind }
  | { page: 'project'; id: string }
  | { page: 'logs'; id: string; stepId?: string }
  | { page: 'agents' }
  | { page: 'skills' }
  | { page: 'connections' }
  | { page: 'approvals' }
  | { page: 'system' }
  | { page: 'settings' }
  | { page: 'live' };

export function parseHash(hash: string): Route {
  const [, page, id, sub, stepId] = hash.replace(/^#/, '').split('/');
  // "#/new" alone opens the form most people want; an unknown kind does too.
  if (page === 'new') {
    return { page: 'new', kind: NEW_KINDS.find((k) => k === id) ?? 'project' };
  }
  if (page === 'meetings') return { page: 'meetings' };
  if (page === 'jobs') return { page: 'jobs' };
  if (page === 'connect' && id === 'slack') return { page: 'connect', kind: 'slack' };
  // "tasks" is the old name; links from before the projects view keep working.
  const isProject = page === 'projects' || page === 'tasks';
  if (isProject && id && sub === 'logs') {
    return stepId ? { page: 'logs', id, stepId } : { page: 'logs', id };
  }
  if (isProject && id) return { page: 'project', id };
  if (page === 'models') return { page: 'connections' };
  if (
    page === 'agents' ||
    page === 'skills' ||
    page === 'connections' ||
    page === 'approvals' ||
    page === 'system' ||
    page === 'settings' ||
    page === 'live'
  ) {
    return { page };
  }
  return { page: 'projects' };
}

// Observe the URL itself instead of keeping a second, potentially stale route in state.
// Embedded browsers can update history without dispatching hashchange or popstate.
function subscribeToRoute(onChange: () => void): () => void {
  let lastHash = location.hash;
  const check = () => {
    if (location.hash !== lastHash) {
      lastHash = location.hash;
      onChange();
    }
  };
  addEventListener('hashchange', check);
  addEventListener('popstate', check);
  const timer = setInterval(check, 250);
  return () => {
    removeEventListener('hashchange', check);
    removeEventListener('popstate', check);
    clearInterval(timer);
  };
}

const routeSnapshot = () => location.hash;

export function useRoute(): Route {
  return parseHash(useSyncExternalStore(subscribeToRoute, routeSnapshot));
}

export const go = (hash: string) => {
  location.hash = hash;
};

/** Re-renders every `ms` while `active`, for live elapsed times and growing bars. */
export function useNow(ms: number, active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return now;
}

/** Calls `fn` at most once per `ms`, trailing, so a burst of events causes one reload. */
function useDebounced(fn: () => void, ms: number): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      latest.current();
    }, ms);
  }, [ms]);
}

/** Loads with `load`, then reloads whenever the stream at `streamPath` delivers an event. */
export function useLive<T>(load: () => Promise<T>, streamPath: string, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const reload = useCallback(() => {
    load().then(
      (d) => {
        setData(d);
        setError(null);
      },
      (e: Error) => setError(e),
    );
    // biome-ignore lint/correctness/useExhaustiveDependencies: callers pass their own deps
  }, deps);
  const debounced = useDebounced(reload, 400);
  useEffect(() => {
    reload();
    return subscribe(streamPath, (e) => {
      if (shouldRefetchTaskList(e)) debounced();
    });
  }, [reload, debounced, streamPath]);
  return { data, error, reload };
}

/** A task with its events, kept current over the task's stream with incremental SSE patching. */
export function useTask(id: string) {
  const [task, setTask] = useState<TaskDetailDto | null>(null);
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const reload = useCallback(() => {
    api.get<TaskDetailDto>(`/api/tasks/${id}`).then(setTask, setError);
  }, [id]);
  const debounced = useDebounced(reload, 350);
  useEffect(() => {
    setTask(null);
    setEvents([]);
    reload();
    return subscribe(`/api/stream?taskId=${id}`, (e) => {
      setEvents((list) => (list.some((x) => x.id === e.id) ? list : [...list, e]));
      setTask((prev) => (prev ? patchTaskFromEvent(prev, e) : prev));
      if (shouldRefetchTask(e)) debounced();
    });
  }, [id, reload, debounced]);
  return { task, events, error, reload };
}

export function useAgents(): Map<string, AgentDto> {
  const [agents, setAgents] = useState(new Map<string, AgentDto>());
  useEffect(() => {
    api
      .get<AgentDto[]>('/api/agents')
      .then((list) => setAgents(new Map(list.map((a) => [a.id, a]))));
  }, []);
  return agents;
}
