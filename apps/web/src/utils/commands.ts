import { type AgentDto, projectTitle, type TaskListItem } from '@gantrix/shared';
import type { IconName } from '../components/Icon.tsx';

export interface PaletteCommand {
  id: string;
  group: 'Actions' | 'Navigate' | 'Threads' | 'Agents';
  title: string;
  subtitle?: string;
  shortcut?: string;
  icon: IconName;
  keywords?: string;
  run: () => void;
}

export function buildCommands(opts: {
  projects: readonly TaskListItem[];
  agents: readonly AgentDto[];
  navigate: (hash: string) => void;
  cycleTheme: () => void;
  toggleSidebar: () => void;
  toggleInspector?: () => void;
  themeLabel: string;
}): PaletteCommand[] {
  const { projects, agents, navigate, cycleTheme, toggleSidebar, toggleInspector, themeLabel } =
    opts;

  const actions: PaletteCommand[] = [
    {
      id: 'act-new-project',
      group: 'Actions',
      title: 'New project thread',
      subtitle: 'Launch a multi-agent workspace from a prompt',
      shortcut: '⌘N',
      icon: 'plus',
      keywords: 'create start run prompt launchpad',
      run: () => navigate('/new/project'),
    },
    {
      id: 'act-team-room',
      group: 'Actions',
      title: 'Open Agent Team Chat',
      subtitle: 'Multi-agent room where agents converse with each other',
      icon: 'chat',
      keywords: 'meetings room discuss debate group chat',
      run: () => navigate('/meetings'),
    },
    {
      id: 'act-models',
      group: 'Actions',
      title: 'Connect a model (Local, Gemini, ChatGPT, Claude)',
      subtitle: 'Manage Ollama, local CLIs, and cloud API providers',
      icon: 'cpu',
      keywords: 'ollama gemini openai claude anthropic codex provider api key',
      run: () => navigate('/connections'),
    },
    {
      id: 'act-theme',
      group: 'Actions',
      title: `Switch theme (current: ${themeLabel})`,
      subtitle: 'Cycle Dark / Light / System appearance',
      icon: 'moon',
      keywords: 'dark light mode appearance color',
      run: cycleTheme,
    },
    {
      id: 'act-sidebar',
      group: 'Actions',
      title: 'Toggle left sidebar',
      shortcut: '⌘B',
      icon: 'sidebar',
      keywords: 'nav rail collapse expand',
      run: toggleSidebar,
    },
    ...(toggleInspector
      ? [
          {
            id: 'act-inspector',
            group: 'Actions' as const,
            title: 'Toggle right inspector panel',
            shortcut: '⌘J',
            icon: 'panelRight' as const,
            keywords: 'board gantt files diff preview drawer',
            run: toggleInspector,
          },
        ]
      : []),
  ];

  const nav: PaletteCommand[] = [
    {
      id: 'nav-projects',
      group: 'Navigate',
      title: 'Launchpad & Projects',
      icon: 'layers',
      keywords: 'home workspace threads',
      run: () => navigate('/projects'),
    },
    {
      id: 'nav-agents',
      group: 'Navigate',
      title: 'Agents & Team Roster',
      icon: 'bot',
      keywords: 'employees roles default model',
      run: () => navigate('/agents'),
    },
    {
      id: 'nav-skills',
      group: 'Navigate',
      title: 'Skills & MCP Tools',
      icon: 'sparkles',
      keywords: 'tools plugins skill.md',
      run: () => navigate('/skills'),
    },
    {
      id: 'nav-approvals',
      group: 'Navigate',
      title: 'Pending Approvals & Questions',
      icon: 'hand',
      keywords: 'approve deny review ask',
      run: () => navigate('/approvals'),
    },
    {
      id: 'nav-jobs',
      group: 'Navigate',
      title: 'Scheduled Jobs',
      icon: 'clock',
      keywords: 'cron repeatable automation',
      run: () => navigate('/jobs'),
    },
    {
      id: 'nav-settings',
      group: 'Navigate',
      title: 'Settings',
      icon: 'settings',
      keywords: 'ollama budget slack defaults',
      run: () => navigate('/settings'),
    },
    {
      id: 'nav-system',
      group: 'Navigate',
      title: 'System & Health',
      icon: 'monitor',
      keywords: 'docker cpu ram status',
      run: () => navigate('/system'),
    },
  ];

  const threads: PaletteCommand[] = projects.slice(0, 20).map((p) => ({
    id: `thread-${p.id}`,
    group: 'Threads',
    title: projectTitle(p),
    subtitle: `${p.status.replace('_', ' ')} · ${p.tokensUsed.toLocaleString()} tokens`,
    icon: p.pendingApprovals > 0 ? 'hand' : 'chat',
    keywords: `${p.goal} ${p.description ?? ''} ${p.status}`,
    run: () => navigate(`/projects/${p.id}`),
  }));

  const agentItems: PaletteCommand[] = agents.slice(0, 20).map((a) => ({
    id: `agent-${a.id}`,
    group: 'Agents',
    title: `@${a.name}`,
    subtitle: `${a.model ?? 'default model'} · ${a.description.slice(0, 60)}`,
    icon: 'bot',
    keywords: `${a.name} ${a.description} ${a.model ?? ''}`,
    run: () => navigate('/agents'),
  }));

  return [...actions, ...threads, ...nav, ...agentItems];
}

export function filterCommands(
  commands: readonly PaletteCommand[],
  query: string,
): PaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  const terms = q.split(/\s+/).filter(Boolean);
  return commands.filter((cmd) => {
    const hay =
      `${cmd.title} ${cmd.subtitle ?? ''} ${cmd.group} ${cmd.keywords ?? ''}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}
