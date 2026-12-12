export const TASK_STATUSES = [
  'planning',
  'running',
  'awaiting_approval',
  'succeeded',
  'failed', // a system error the loop can't recover from
  'needs_attention', // a budget ran out before the goal was met
  'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_TASK_STATUSES = [
  'succeeded',
  'failed',
  'needs_attention',
  'cancelled',
] as const;
export const isTerminal = (status: TaskStatus): boolean =>
  (TERMINAL_TASK_STATUSES as readonly string[]).includes(status);

export const STEP_STATUSES = [
  'pending',
  'queued',
  'running',
  'awaiting_approval',
  'delegating', // waiting for a sub-task it handed to another agent
  'judging',
  'succeeded',
  'failed',
  'superseded', // replaced by a replan
  'cancelled',
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const APPROVAL_STATUSES = ['pending', 'approved', 'denied'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/**
 * Where a model runs: Ollama, anything that speaks the OpenAI or the Anthropic API, or the
 * local Claude Code CLI (`claude -p`, for agents only), or any HTTP server described by a
 * request template ("http", for agents only).
 */
export const MODEL_PROVIDERS = [
  'ollama',
  'openai',
  'anthropic',
  'gemini',
  'claude-code',
  'codex',
  'http',
] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/**
 * Service connections: saved credentials for an outside service, not a model. "github" holds
 * a token (Authorization header) and optional org/repos; "slack" holds the bot token (and an
 * app token for Socket Mode) of an existing Slack app, plus a channel.
 */
export const SERVICE_PROVIDERS = ['github', 'slack'] as const;
export type ServiceProvider = (typeof SERVICE_PROVIDERS)[number];

export const CONNECTION_PROVIDERS = [...MODEL_PROVIDERS, ...SERVICE_PROVIDERS] as const;
export type ConnectionProvider = (typeof CONNECTION_PROVIDERS)[number];

export const isServiceProvider = (p: string): p is ServiceProvider =>
  (SERVICE_PROVIDERS as readonly string[]).includes(p);

/** Where skills can be searched online. */
export const SKILL_SEARCH_SOURCES = ['skills-sh', 'featured', 'github', 'github-code'] as const;
export type SkillSearchSource = (typeof SKILL_SEARCH_SOURCES)[number];
