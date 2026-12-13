import type { AgentDto, ModelSource, TaskListItem } from '@gantrix/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CommandPalette } from '../../src/components/CommandPalette.tsx';
import { JobFailureBanner, JobFailureConfirmationModal } from '../../src/components/JobsPanel.tsx';
import {
  filterModelOptions,
  ModelCombobox,
  providerBadge,
} from '../../src/components/ModelPicker.tsx';
import { parseHash } from '../../src/hooks.ts';
import { ConnectionsPage } from '../../src/pages/ConnectionsPage.tsx';
import { MeetingsPage } from '../../src/pages/MeetingsPage.tsx';
import { NewProject } from '../../src/pages/ProjectsPage.tsx';
import { SkillsPage } from '../../src/pages/SkillsPage.tsx';
import { nextThemeMode, resolveTheme } from '../../src/theme.ts';
import { buildCommands, filterCommands } from '../../src/utils/commands.ts';
import { buildFileTree } from '../../src/utils/file-tree.ts';
import {
  patchTaskFromEvent,
  shouldRefetchTask,
  shouldRefetchTaskList,
} from '../../src/utils/stream-patch.ts';
import { computeLineDiff, highlightCodeLine } from '../../src/utils/syntax.ts';
import {
  createRoom,
  orderSpeakers,
  resolveAgentLocality,
  splitThinking,
  synthesizeGoalFromRoom,
} from '../../src/utils/team-chat.ts';
import { parseToolCall } from '../../src/utils/tool-format.ts';

const makeAgent = (id: string, name: string, model = 'qwen3:8b'): AgentDto => ({
  id,
  name,
  description: `${name} role`,
  systemPrompt: '',
  model,
  modelBaseUrl: null,
  connectionId: null,
  slackConnectionId: null,
  githubConnectionId: null,
  setup: null,
  avatar: null,
  maxConcurrency: 1,
  stepTimeoutMinutes: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  skills: [],
});

describe('Theme system', () => {
  it('resolves explicit dark/light and system modes and cycles predictably', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(nextThemeMode('dark')).toBe('light');
    expect(nextThemeMode('light')).toBe('system');
    expect(nextThemeMode('system')).toBe('dark');
  });
});

describe('Searchable model combobox', () => {
  const sources: ModelSource[] = [
    { connectionId: null, name: 'Ollama (default)', provider: 'ollama', models: ['qwen3:8b'] },
    {
      connectionId: 'c-gem',
      name: 'google-gemini',
      provider: 'gemini',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    },
    { connectionId: 'c-oai', name: 'openai', provider: 'openai', models: ['gpt-4.1'] },
    { connectionId: 'c-cl', name: 'claude-cli', provider: 'claude-code', models: ['sonnet'] },
  ];

  it('filters across local and cloud providers and respects modelServersOnly', () => {
    const geminiHits = filterModelOptions(sources, 'gemini');
    expect(geminiHits.map((m) => m.model)).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash']);
    expect(geminiHits[0]?.locality).toBe('cloud');

    const localHits = filterModelOptions(sources, 'local');
    expect(localHits.map((m) => m.model)).toEqual(['qwen3:8b']);

    const chatOnly = filterModelOptions(sources, '', true);
    expect(chatOnly.some((m) => m.provider === 'claude-code')).toBe(false);
    expect(chatOnly.some((m) => m.provider === 'gemini')).toBe(true);
    expect(providerBadge('gemini').short).toBe('Gemini');
  });
});

describe('Command palette', () => {
  it('builds and filters actions, threads, navigation, and agents', () => {
    const projects = [
      {
        id: 't1',
        name: 'Crumb Bakery Site',
        goal: 'Build a bakery site',
        description: null,
        status: 'running',
        tokensUsed: 1200,
        pendingApprovals: 1,
      },
    ] as unknown as TaskListItem[];
    const agents = [makeAgent('a1', 'cto', 'claude-sonnet')];
    const navigated: string[] = [];
    const commands = buildCommands({
      projects,
      agents,
      navigate: (h) => navigated.push(h),
      cycleTheme: () => {},
      toggleSidebar: () => {},
      toggleInspector: () => {},
      themeLabel: 'dark',
    });

    const geminiCmds = filterCommands(commands, 'gemini');
    expect(geminiCmds.length).toBeGreaterThan(0);
    geminiCmds[0]?.run();
    expect(navigated[0]).toBe('/connections');

    const threadHits = filterCommands(commands, 'crumb');
    expect(threadHits.some((c) => c.id === 'thread-t1')).toBe(true);
    expect(parseHash('#/models')).toEqual({ page: 'connections' });
  });
});

describe('Team Room agent-to-agent chat helpers', () => {
  const cto = makeAgent('a1', 'cto');
  const designer = makeAgent('a2', 'designer');
  const engineer = makeAgent('a3', 'engineer');
  const team = [cto, designer, engineer];

  it('splits reasoning <think> blocks cleanly', () => {
    const out = splitThinking('<think>weighing tradeoffs</think>\nUse Postgres.');
    expect(out.thinking).toBe('weighing tradeoffs');
    expect(out.body).toBe('Use Postgres.');
  });

  it('routes @mentions first and excludes the previous speaker on follow-up rounds', () => {
    const mentioned = orderSpeakers(team, 'Hey @designer what do you think?');
    expect(mentioned.map((a) => a.name)).toEqual(['designer']);

    const followUp = orderSpeakers(team, 'Looks solid overall.', 'cto');
    expect(followUp.map((a) => a.name)).toEqual(['designer', 'engineer']);
  });

  it('synthesizes a project goal from room history', () => {
    const room = createRoom('Design System', ['a1', 'a2']);
    room.messages.push(
      {
        id: '1',
        speaker: 'You',
        text: 'Plan a dark mode token system',
        at: '2026-12-01T00:00:00Z',
      },
      {
        id: '2',
        speaker: 'cto',
        text: 'Use CSS custom properties with data-theme.',
        at: '2026-12-01T00:01:00Z',
      },
    );
    const goal = synthesizeGoalFromRoom(room);
    expect(goal).toContain('Plan a dark mode token system');
    expect(goal).toContain('cto: Use CSS custom properties');

    const planned = createRoom('Sprint Sync', ['a1'], {
      mode: 'planned',
      projectId: 'p-1',
      projectTitle: 'WhatsApp CMO',
    });
    expect(planned.mode).toBe('planned');
    expect(planned.projectId).toBe('p-1');

    const localLoc = resolveAgentLocality({ connectionId: null, model: 'qwen3:8b' }, undefined, []);
    expect(localLoc.isLocal).toBe(true);
    expect(localLoc.providerLabel).toBe('Ollama');

    const cloudLoc = resolveAgentLocality(
      { connectionId: 'c1', model: 'gemini-2.5-pro' },
      undefined,
      [
        {
          id: 'c1',
          name: 'google-gemini',
          provider: 'gemini',
          baseUrl: null,
          effectiveUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          headers: {},
          isLocal: false,
          request: null,
          settings: {},
          createdAt: '',
          updatedAt: '',
        },
      ],
    );
    expect(cloudLoc.isLocal).toBe(false);
    expect(cloudLoc.providerLabel).toBe('Gemini');
  });
});

describe('File tree, syntax highlighter, diff engine, and tool-call parser', () => {
  it('builds a folder-first sorted tree from flat workspace paths', () => {
    const tree = buildFileTree([
      'README.md',
      'site/styles.css',
      'site/index.html',
      'design/tokens.json',
    ]);
    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:design',
      'dir:site',
      'file:README.md',
    ]);
    expect(tree[1]?.children.map((c) => c.name)).toEqual(['index.html', 'styles.css']);
  });

  it('escapes HTML safely while highlighting code and computes line diffs', () => {
    const html = highlightCodeLine('const x = "<script>alert(1)</script>";', 'ts');
    expect(html).not.toContain('<script>');
    expect(html).toContain('tok-kw');
    expect(html).toContain('tok-str');

    const diff = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    expect(diff.filter((d) => d.kind === 'del').map((d) => d.text)).toEqual(['b']);
    expect(diff.filter((d) => d.kind === 'add').map((d) => d.text)).toEqual(['b2', 'd']);
  });

  it('parses structured shell and file tool calls cleanly', () => {
    const sh = parseToolCall('shell', 'shell {"command":"npm test"}');
    expect(sh.kind).toBe('shell');
    expect(sh.command).toBe('npm test');

    const wr = parseToolCall('write_file', 'write_file {"path":"site/index.html","content":"..."}');
    expect(wr.kind).toBe('write');
    expect(wr.filePath).toBe('site/index.html');
  });
});

describe('T3 UI component render smoke tests', () => {
  it('renders CommandPalette, ModelCombobox, ConnectionsPage, MeetingsPage, and NewProject without runtime errors', () => {
    const cmdHtml = renderToStaticMarkup(
      createElement(CommandPalette, {
        open: true,
        onClose: () => {},
        commands: buildCommands({
          projects: [],
          agents: [makeAgent('a1', 'cto', 'gemini-2.5-pro')],
          navigate: () => {},
          cycleTheme: () => {},
          toggleSidebar: () => {},
          themeLabel: 'dark',
        }),
      }),
    );
    expect(cmdHtml).toContain('Jump to a thread, agent, model, or action');
    expect(cmdHtml).toContain('Connect a model (Local, Gemini, ChatGPT, Claude)');

    const comboHtml = renderToStaticMarkup(
      createElement(ModelCombobox, {
        compact: true,
        connectionId: '',
        model: 'gemini-2.5-pro',
        onChange: () => {},
      }),
    );
    expect(comboHtml).toContain('gemini-2.5-pro');
    expect(comboHtml).toContain('Local &amp; Open Source');
    expect(comboHtml).toContain('Thinking Level');
    expect(comboHtml).toContain('Low');
    expect(comboHtml).toContain('Medium');
    expect(comboHtml).toContain('High');
    expect(comboHtml).toContain('Extra');

    const hubHtml = renderToStaticMarkup(createElement(ConnectionsPage));
    expect(hubHtml).toContain('Models &amp; Providers');
    expect(hubHtml).toContain('Google Gemini');
    expect(hubHtml).toContain('OpenAI / ChatGPT');
    expect(hubHtml).toContain('Anthropic / Claude');
    expect(hubHtml).toContain('Ollama');

    const roomHtml = renderToStaticMarkup(createElement(MeetingsPage));
    expect(roomHtml).toContain('Meetings');
    expect(roomHtml).toContain('Ad-hoc');
    expect(roomHtml).toContain('Planned');
    expect(roomHtml).toContain('Start Project');
    expect(roomHtml).toContain('1R');
    expect(roomHtml).toContain('2R');
    expect(roomHtml).toContain('3R');

    const launchHtml = renderToStaticMarkup(
      createElement(NewProject, { embedded: true, onClose: () => {} }),
    );
    expect(launchHtml).toContain('Describe a goal for your AI team');
    expect(launchHtml).toContain('Options');
    expect(launchHtml).toContain('Start');

    const skillsHtml = renderToStaticMarkup(createElement(SkillsPage));
    expect(skillsHtml).toContain('Skills &amp; MCP Tools');
    expect(skillsHtml).toContain('Create Skill');

    const blockedJob = {
      id: 'job-1',
      name: 'Daily Digest',
      description: null,
      goal: 'Send daily digest',
      steps: [],
      schedule: '0 9 * * *',
      timezone: 'UTC',
      enabled: true,
      budget: null,
      approveAll: null,
      slack: false,
      nextRunAt: null,
      lastRun: { id: 't3', status: 'failed' as const, createdAt: '2026-12-12T09:00:00.000Z' },
      failureGuard: {
        consecutiveFailedDays: 3,
        threshold: 3,
        requiresConfirmation: true,
        recentFailures: [
          {
            id: 't3',
            day: '2026-12-12',
            status: 'failed' as const,
            error: 'Rate limited',
            createdAt: '2026-12-12T09:00:00.000Z',
          },
          {
            id: 't2',
            day: '2026-12-11',
            status: 'failed' as const,
            error: 'Rate limited',
            createdAt: '2026-12-11T09:00:00.000Z',
          },
          {
            id: 't1',
            day: '2026-12-10',
            status: 'failed' as const,
            error: 'Rate limited',
            createdAt: '2026-12-10T09:00:00.000Z',
          },
        ],
        acknowledgedAt: null,
      },
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-12T09:00:00.000Z',
    };
    const bannerHtml = renderToStaticMarkup(
      createElement(JobFailureBanner, { jobs: [blockedJob], onReview: () => {} }),
    );
    expect(bannerHtml).toContain('Daily Digest');
    expect(bannerHtml).toContain('Review &amp; Confirm');

    const modalHtml = renderToStaticMarkup(
      createElement(JobFailureConfirmationModal, {
        job: blockedJob,
        onClose: () => {},
        onResolved: () => {},
      }),
    );
    expect(modalHtml).toContain('Failed 3 days in a row');
    expect(modalHtml).toContain('Resume &amp; Run Now');
    expect(modalHtml).toContain('Resume schedule');
    expect(modalHtml).toContain('Pause job');
  });
});

describe('Incremental SSE stream patching', () => {
  it('patches step and task statuses in place and skips refetches for noisy tool calls', () => {
    const task = {
      id: 't1',
      status: 'running',
      finishedAt: null,
      agentIds: null,
      steps: [{ id: 's1', status: 'queued', attempt: 1, startedAt: null, finishedAt: null }],
      approvals: [],
    } as unknown as Parameters<typeof patchTaskFromEvent>[0];

    const toolEvent = {
      id: 1,
      taskId: 't1',
      at: '2026-12-12T00:00:00Z',
      type: 'step.tool_call' as const,
      stepId: 's1',
      tool: 'read_file',
      summary: '{}',
      autoApproved: true,
    };
    expect(shouldRefetchTask(toolEvent)).toBe(false);
    expect(shouldRefetchTaskList(toolEvent)).toBe(false);

    const runningEvent = {
      id: 2,
      taskId: 't1',
      at: '2026-12-12T00:00:01Z',
      type: 'step.status' as const,
      stepId: 's1',
      key: 'step_1',
      status: 'running' as const,
      attempt: 1,
    };
    const patched = patchTaskFromEvent(task, runningEvent);
    expect(patched.steps[0]?.status).toBe('running');
    expect(patched.steps[0]?.startedAt).toBe('2026-12-12T00:00:01Z');
    expect(shouldRefetchTask(runningEvent)).toBe(false);
    expect(shouldRefetchTaskList(runningEvent)).toBe(true);
  });
});
