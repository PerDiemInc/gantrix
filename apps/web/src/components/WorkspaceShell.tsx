import {
  type AgentDto,
  isTerminal,
  type JobDto,
  type LiveAgentDto,
  type LiveDto,
  projectTitle,
  type TaskListItem,
} from '@gantrix/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { api, subscribe } from '../api.ts';
import { ago } from '../format.ts';
import { go, type Route, useLive } from '../hooks.ts';
import { useTheme } from '../theme.ts';
import { buildCommands } from '../utils/commands.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { Icon, type IconName } from './Icon.tsx';

export function WorkspaceShell({
  route,
  pendingApprovals,
  onForgetToken,
  children,
}: {
  route: Route;
  pendingApprovals: number;
  onForgetToken: () => void;
  children: ReactNode;
}) {
  const { mode, cycle } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem('gantrix.sidebar') !== 'closed';
    } catch {
      return true;
    }
  });
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [projects, setProjects] = useState<TaskListItem[]>([]);
  const [agents, setAgents] = useState<AgentDto[]>([]);
  const [liveAgents, setLiveAgents] = useState<LiveAgentDto[]>([]);
  const [health, setHealth] = useState<{ api: boolean; localModels: number; activeAgents: number }>(
    { api: true, localModels: 0, activeAgents: 0 },
  );
  const [accountMenu, setAccountMenu] = useState(false);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('gantrix.sidebar', next ? 'open' : 'closed');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const loadSidebar = () => {
      api
        .get<TaskListItem[]>('/api/tasks?limit=30')
        .then(setProjects)
        .catch(() => {});
      api
        .get<AgentDto[]>('/api/agents')
        .then(setAgents)
        .catch(() => {});
      api
        .get<LiveDto>('/api/live')
        .then((live) => {
          const localModels = live.servers.reduce(
            (sum, s) => sum + (s.available ? s.models.length : 0),
            0,
          );
          setLiveAgents(live.agents);
          setHealth({ api: true, localModels, activeAgents: live.agents.length });
        })
        .catch(() => setHealth((h) => ({ ...h, api: false })));
    };
    loadSidebar();
    const poll = setInterval(() => {
      if (!document.hidden) {
        api
          .get<LiveDto>('/api/live')
          .then((live) => {
            const localModels = live.servers.reduce(
              (sum, s) => sum + (s.available ? s.models.length : 0),
              0,
            );
            setLiveAgents(live.agents);
            setHealth({ api: true, localModels, activeAgents: live.agents.length });
          })
          .catch(() => {});
      }
    }, 5_000);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribe('/api/stream', () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        loadSidebar();
      }, 600);
    });
    return () => {
      clearInterval(poll);
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, []);

  // Global keyboard shortcuts: Cmd/Ctrl+K (palette), Cmd/Ctrl+B (sidebar), Cmd/Ctrl+J (inspector)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setCmdkOpen((v) => !v);
      } else if (key === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if (key === 'j') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('gantrix:toggle-inspector'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSidebar]);

  const commands = useMemo(
    () =>
      buildCommands({
        projects,
        agents,
        navigate: go,
        cycleTheme: cycle,
        toggleSidebar,
        ...(route.page === 'project'
          ? {
              toggleInspector: () => {
                window.dispatchEvent(new CustomEvent('gantrix:toggle-inspector'));
              },
            }
          : {}),
        themeLabel: mode,
      }),
    [projects, agents, cycle, mode, route.page, toggleSidebar],
  );

  const activeNav =
    route.page === 'project' || route.page === 'logs' || route.page === 'live'
      ? 'projects'
      : route.page === 'connect'
        ? 'connections'
        : route.page === 'new'
          ? route.kind === 'agent'
            ? 'agents'
            : 'projects'
          : route.page;

  const isFullBleed = route.page === 'project' || route.page === 'meetings';
  const themeIcon: IconName = mode === 'dark' ? 'moon' : mode === 'light' ? 'sun' : 'monitor';

  const { data: liveJobs } = useLive(() => api.get<JobDto[]>('/api/jobs'), '/api/stream', []);
  const jobsNeedingConfirm = (liveJobs ?? []).filter(
    (j) => j.failureGuard?.requiresConfirmation,
  ).length;

  const primaryNav: { id: string; href: string; label: string; icon: IconName; badge?: number }[] =
    [
      { id: 'projects', href: '#/projects', label: 'Home', icon: 'layers' },
      { id: 'meetings', href: '#/meetings', label: 'Meetings', icon: 'chat' },
      {
        id: 'jobs',
        href: '#/jobs',
        label: 'Schedules',
        icon: 'clock',
        ...(jobsNeedingConfirm > 0 ? { badge: jobsNeedingConfirm } : {}),
      },
      { id: 'agents', href: '#/agents', label: 'Team', icon: 'bot' },
      { id: 'skills', href: '#/skills', label: 'Skills', icon: 'sparkles' },
      { id: 'connections', href: '#/connections', label: 'Models', icon: 'cpu' },
      ...(pendingApprovals > 0
        ? [
            {
              id: 'approvals',
              href: '#/approvals',
              label: 'Approvals',
              icon: 'hand' as IconName,
              badge: pendingApprovals,
            },
          ]
        : []),
    ];

  return (
    <div className={`ws-shell${sidebarOpen ? '' : ' sidebar-collapsed'}`}>
      <aside className="ws-sidebar" aria-label="Workspace navigation">
        <div className="ws-side-top">
          <a href="#/projects" className="ws-brand">
            <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
              <rect x="1" y="3" width="9" height="3" rx="1" className="b1" />
              <rect x="5" y="7" width="10" height="3" rx="1" className="b2" />
              <rect x="3" y="11" width="6" height="3" rx="1" className="b3" />
            </svg>
            <span>Gantrix</span>
          </a>
          <button
            type="button"
            className="icon-btn"
            onClick={toggleSidebar}
            title="Collapse sidebar (⌘B)"
            aria-label="Collapse sidebar"
          >
            <Icon name="sidebar" size={15} />
          </button>
        </div>

        <button
          type="button"
          className="ws-search-btn"
          onClick={() => setCmdkOpen(true)}
          aria-label="Open command palette"
        >
          <Icon name="search" size={14} />
          <span>Search</span>
          <kbd className="kbd">⌘K</kbd>
        </button>

        <nav className="ws-nav" aria-label="Main sections">
          {primaryNav.map((item) => (
            <a
              key={item.id}
              href={item.href}
              className={`ws-nav-item${activeNav === item.id ? ' active' : ''}`}
            >
              <Icon name={item.icon} size={15} />
              <span>{item.label}</span>
              {item.badge ? <span className="badge push">{item.badge}</span> : null}
            </a>
          ))}
        </nav>

        {liveAgents.length > 0 && (
          <div className="ws-running-box">
            <div className="ws-section-head">
              <span>Running ({liveAgents.length})</span>
              <a href="#/live" className="muted small">
                All
              </a>
            </div>
            <ul className="ws-running-list" aria-label="Running agents">
              {liveAgents.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <a
                    href={`#/projects/${a.taskId}`}
                    className="ws-running-item"
                    title={`${a.agentName} · ${a.stepTitle ?? a.role} · ${a.model} (${a.isLocal ? 'Local' : 'Cloud'})`}
                  >
                    <span className="ws-status-dot s-running pulse" aria-hidden="true" />
                    <span className="ws-thread-title">{a.agentName}</span>
                    <span className={`locality-pill ${a.isLocal ? 'local' : 'cloud'}`}>
                      {a.isLocal ? 'Local' : 'Cloud'}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="ws-threads-section">
          <div className="ws-section-head">
            <span>Recent</span>
          </div>
          <ul className="ws-thread-list" aria-label="Recent project threads">
            {projects.length === 0 ? (
              <li className="muted small ws-thread-empty">No projects yet</li>
            ) : (
              projects.slice(0, 12).map((p) => {
                const active = route.page === 'project' && route.id === p.id;
                const live = !isTerminal(p.status);
                return (
                  <li key={p.id}>
                    <a
                      href={`#/projects/${p.id}`}
                      className={`ws-thread-item${active ? ' active' : ''}`}
                      title={projectTitle(p)}
                    >
                      <span
                        className={`ws-status-dot s-${p.status}${live ? ' pulse' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="ws-thread-title">{projectTitle(p)}</span>
                      {p.pendingApprovals > 0 ? (
                        <span className="badge">{p.pendingApprovals}</span>
                      ) : (
                        <span className="ws-thread-age muted">{ago(p.createdAt)}</span>
                      )}
                    </a>
                  </li>
                );
              })
            )}
          </ul>
        </div>

        <footer className="ws-side-footer">
          <div className="ws-health-bar">
            <a
              href="#/live"
              className="ws-health-pill"
              title={
                health.api
                  ? `API online · ${health.activeAgents} active agent(s) · ${health.localModels} loaded local model(s)`
                  : 'API unreachable'
              }
            >
              <span className={`health-dot ${health.api ? 'ok' : 'down'}`} aria-hidden="true" />
              <span className="small">
                {health.activeAgents > 0
                  ? `${health.activeAgents} running`
                  : health.api
                    ? 'Ready'
                    : 'Offline'}
              </span>
            </a>
            <div className="ws-footer-controls">
              <button
                type="button"
                className="icon-btn"
                onClick={cycle}
                title={`Theme: ${mode}`}
                aria-label={`Switch theme (current: ${mode})`}
              >
                <Icon name={themeIcon} size={14} />
              </button>
              <div className="ws-account-wrap">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setAccountMenu((v) => !v)}
                  title="Settings & Integrations"
                  aria-label="Settings and integrations menu"
                  aria-expanded={accountMenu}
                >
                  <Icon name="settings" size={14} />
                </button>
                {accountMenu && (
                  <div className="ws-account-menu">
                    <button
                      type="button"
                      className="ws-menu-item"
                      onClick={() => {
                        setAccountMenu(false);
                        go('/settings');
                      }}
                    >
                      <Icon name="settings" size={14} /> Settings
                    </button>
                    <button
                      type="button"
                      className="ws-menu-item"
                      onClick={() => {
                        setAccountMenu(false);
                        go('/connect/slack');
                      }}
                    >
                      <Icon name="hash" size={14} /> Connect Slack
                    </button>
                    <button
                      type="button"
                      className="ws-menu-item"
                      onClick={() => {
                        setAccountMenu(false);
                        go('/system');
                      }}
                    >
                      <Icon name="monitor" size={14} /> System Health
                    </button>
                    <button
                      type="button"
                      className="ws-menu-item danger"
                      onClick={() => {
                        setAccountMenu(false);
                        onForgetToken();
                      }}
                    >
                      <Icon name="x" size={14} /> Forget API token
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </footer>
      </aside>

      <div className="ws-main-wrap">
        {!sidebarOpen && (
          <div className="ws-floating-rail">
            <button
              type="button"
              className="icon-btn"
              onClick={toggleSidebar}
              title="Open sidebar (⌘B)"
              aria-label="Open sidebar"
            >
              <Icon name="sidebar" size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setCmdkOpen(true)}
              title="Command palette (⌘K)"
              aria-label="Open command palette"
            >
              <Icon name="search" size={15} />
            </button>
          </div>
        )}
        <main id="main" tabIndex={-1} className={isFullBleed ? 'ws-main-bleed' : 'ws-main-page'}>
          {children}
        </main>
      </div>

      <CommandPalette open={cmdkOpen} onClose={() => setCmdkOpen(false)} commands={commands} />
    </div>
  );
}
