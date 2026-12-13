import {
  isTerminal,
  type JobFailureGuardDto,
  type JobFailureRunDto,
  type TaskStatus,
  TERMINAL_TASK_STATUSES,
} from '@gantrix/shared';
import { and, desc, eq, inArray, notInArray } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { agents, appSettings, jobs, tasks } from '../db/schema.ts';
import { createTask, STOPPED_BY_USER } from './commands.ts';
import type { EngineDeps } from './deps.ts';

export const JOB_FAILURE_CONFIRMATION_DAYS = 3;

const ackKey = (jobId: string) => `job_failure_ack:${jobId}`;

export interface JobRunHistoryRow {
  id: string;
  status: TaskStatus;
  error: string | null;
  createdAt: Date;
}

function dayInTimezone(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Pure circuit-breaker evaluator for scheduled jobs.
 *
 * Counts consecutive distinct calendar days (in the job's timezone) whose latest finished
 * run failed since the last success or user confirmation. Once a scheduled job has failed
 * `threshold` (default 3) days in a row, automatic triggers pause and require confirmation.
 */
export function evaluateJobFailureStreak(
  runs: readonly JobRunHistoryRow[],
  options: {
    timezone: string;
    hasSchedule: boolean;
    acknowledgedAt?: Date | string | null;
    threshold?: number;
  },
): JobFailureGuardDto {
  const threshold = options.threshold ?? JOB_FAILURE_CONFIRMATION_DAYS;
  const ackDate =
    options.acknowledgedAt instanceof Date
      ? options.acknowledgedAt
      : typeof options.acknowledgedAt === 'string' && options.acknowledgedAt
        ? new Date(options.acknowledgedAt)
        : null;
  const ackMs = ackDate && !Number.isNaN(ackDate.getTime()) ? ackDate.getTime() : null;

  // Ensure newest-first order regardless of caller sorting.
  const ordered = [...runs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  // Track the most recent decisive outcome per local calendar day.
  const seenDays = new Set<string>();
  const recentFailures: JobFailureRunDto[] = [];

  for (const run of ordered) {
    if (ackMs !== null && run.createdAt.getTime() <= ackMs) break;

    // Ignore in-flight runs, manually cancelled runs, or manually paused runs.
    if (!isTerminal(run.status) || run.status === 'cancelled') continue;
    if (run.status === 'needs_attention' && run.error === STOPPED_BY_USER) continue;

    const day = dayInTimezone(run.createdAt, options.timezone);
    if (seenDays.has(day)) continue;
    seenDays.add(day);

    if (run.status === 'succeeded') {
      break;
    }

    // `failed` or budget-exhausted `needs_attention` counts as a failed day.
    recentFailures.push({
      id: run.id,
      day,
      status: run.status,
      error: run.error,
      createdAt: run.createdAt.toISOString(),
    });
  }

  const consecutiveFailedDays = recentFailures.length;
  return {
    consecutiveFailedDays,
    threshold,
    requiresConfirmation: options.hasSchedule && consecutiveFailedDays >= threshold,
    recentFailures: recentFailures.slice(0, 7),
    acknowledgedAt: ackDate && !Number.isNaN(ackDate.getTime()) ? ackDate.toISOString() : null,
  };
}

export async function loadJobFailureAck(db: Db, jobId: string): Promise<string | null> {
  const row = await db.query.appSettings.findFirst({ where: eq(appSettings.key, ackKey(jobId)) });
  const v = row?.value as { acknowledgedAt?: unknown } | undefined;
  return typeof v?.acknowledgedAt === 'string' && v.acknowledgedAt ? v.acknowledgedAt : null;
}

export async function acknowledgeJobFailures(
  db: Db,
  jobId: string,
  at: Date = new Date(),
): Promise<string> {
  const iso = at.toISOString();
  await db
    .insert(appSettings)
    .values({ key: ackKey(jobId), value: { acknowledgedAt: iso } })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: { acknowledgedAt: iso }, updatedAt: at },
    });
  return iso;
}

export async function clearJobFailureAck(db: Db, jobId: string): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, ackKey(jobId)));
}

export async function getJobFailureGuard(
  db: Db,
  job: { id: string; schedule: string | null; timezone: string },
): Promise<JobFailureGuardDto> {
  const [recent, acknowledgedAt] = await Promise.all([
    db
      .select({
        id: tasks.id,
        status: tasks.status,
        error: tasks.error,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .where(eq(tasks.jobId, job.id))
      .orderBy(desc(tasks.createdAt))
      .limit(40),
    loadJobFailureAck(db, job.id),
  ]);
  return evaluateJobFailureStreak(recent, {
    timezone: job.timezone,
    hasSchedule: Boolean(job.schedule),
    acknowledgedAt,
  });
}

export type RunOutcome =
  | { started: true; taskId: string }
  | {
      started: false;
      reason: 'running' | 'gone' | 'agents' | 'empty' | 'consecutive_failures';
      detail: string;
    };

/**
 * Starts one run of a job: a new project whose plan is the job's steps, in order.
 * A job doesn't overlap itself: while a run is still going, a new one isn't started.
 * Scheduled runs pause automatically after 3 consecutive failing days until confirmed.
 */
export async function startJobRun(
  deps: EngineDeps,
  jobId: string,
  options: { source?: 'schedule' | 'manual' } = {},
): Promise<RunOutcome> {
  const { db } = deps;
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (!job) return { started: false, reason: 'gone', detail: 'The job no longer exists.' };
  if (job.steps.length === 0) {
    return { started: false, reason: 'empty', detail: 'The job has no steps.' };
  }
  if (options.source === 'schedule') {
    const guard = await getJobFailureGuard(db, job);
    if (guard.requiresConfirmation) {
      return {
        started: false,
        reason: 'consecutive_failures',
        detail: `Paused automatic runs after ${guard.consecutiveFailedDays} failing days in a row. Confirm in the dashboard before running again.`,
      };
    }
  }
  const active = await db.query.tasks.findFirst({
    columns: { id: true },
    where: and(eq(tasks.jobId, job.id), notInArray(tasks.status, [...TERMINAL_TASK_STATUSES])),
  });
  if (active) {
    return {
      started: false,
      reason: 'running',
      detail: 'The previous run of this job is still going.',
    };
  }
  const wanted = [...new Set(job.steps.map((s) => s.agentId))];
  const found = await db.select({ id: agents.id }).from(agents).where(inArray(agents.id, wanted));
  if (found.length !== wanted.length) {
    return {
      started: false,
      reason: 'agents',
      detail: 'An agent used by this job was deleted. Edit the job and pick another.',
    };
  }
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const task = await createTask(deps, {
    goal: job.goal,
    name: `${job.name} · ${stamp}`,
    ...(job.description ? { description: job.description } : {}),
    slack: job.slack,
    ...(job.budget ? { budget: job.budget } : {}),
    ...(job.approveAll === null ? {} : { approveAll: job.approveAll }),
    job: { id: job.id, steps: job.steps },
  });
  return { started: true, taskId: task.id };
}
