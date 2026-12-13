import { describe, expect, it } from 'vitest';
import { STOPPED_BY_USER } from '../../src/engine/commands.ts';
import { evaluateJobFailureStreak, type JobRunHistoryRow } from '../../src/engine/job-runs.ts';

const run = (
  id: string,
  iso: string,
  status: JobRunHistoryRow['status'],
  error: string | null = null,
): JobRunHistoryRow => ({
  id,
  status,
  error,
  createdAt: new Date(iso),
});

describe('Scheduled job 3-consecutive-day failure circuit breaker', () => {
  it('requires confirmation after 3 consecutive failing days so Day 4 is blocked', () => {
    const guard = evaluateJobFailureStreak(
      [
        run('d3', '2026-12-12T09:00:00Z', 'failed', 'API timeout'),
        run('d2', '2026-12-11T09:00:00Z', 'failed', 'Model unavailable'),
        run('d1', '2026-12-10T09:00:00Z', 'needs_attention', 'Budget reached'),
      ],
      { timezone: 'UTC', hasSchedule: true },
    );

    expect(guard.consecutiveFailedDays).toBe(3);
    expect(guard.threshold).toBe(3);
    expect(guard.requiresConfirmation).toBe(true);
    expect(guard.recentFailures.map((f) => f.day)).toEqual([
      '2026-12-12',
      '2026-12-11',
      '2026-12-10',
    ]);
  });

  it('does not count multiple failures on the same day as multiple failing days', () => {
    const guard = evaluateJobFailureStreak(
      [
        run('d2-b', '2026-12-12T15:00:00Z', 'failed', 'Retry failed'),
        run('d2-a', '2026-12-12T09:00:00Z', 'failed', 'Morning failed'),
        run('d1', '2026-12-11T09:00:00Z', 'failed', 'Day 1 failed'),
      ],
      { timezone: 'UTC', hasSchedule: true },
    );

    expect(guard.consecutiveFailedDays).toBe(2);
    expect(guard.requiresConfirmation).toBe(false);
  });

  it('breaks the streak when a later run on the same day or a subsequent day succeeds', () => {
    const guard = evaluateJobFailureStreak(
      [
        run('d3-ok', '2026-12-12T11:00:00Z', 'succeeded'),
        run('d3-fail', '2026-12-12T09:00:00Z', 'failed', 'Transient error'),
        run('d2', '2026-12-11T09:00:00Z', 'failed', 'Err 2'),
        run('d1', '2026-12-10T09:00:00Z', 'failed', 'Err 1'),
      ],
      { timezone: 'UTC', hasSchedule: true },
    );

    expect(guard.consecutiveFailedDays).toBe(0);
    expect(guard.requiresConfirmation).toBe(false);
  });

  it('resets after user acknowledgement so previous failing days do not re-trigger the gate', () => {
    const guard = evaluateJobFailureStreak(
      [
        run('d3', '2026-12-12T09:00:00Z', 'failed', 'Err 3'),
        run('d2', '2026-12-11T09:00:00Z', 'failed', 'Err 2'),
        run('d1', '2026-12-10T09:00:00Z', 'failed', 'Err 1'),
      ],
      {
        timezone: 'UTC',
        hasSchedule: true,
        acknowledgedAt: '2026-12-12T10:00:00Z',
      },
    );

    expect(guard.consecutiveFailedDays).toBe(0);
    expect(guard.requiresConfirmation).toBe(false);
    expect(guard.acknowledgedAt).toBe('2026-12-12T10:00:00.000Z');
  });

  it('ignores manually stopped or cancelled runs and never blocks manual-only jobs', () => {
    const runs = [
      run('d4', '2026-12-13T09:00:00Z', 'needs_attention', STOPPED_BY_USER),
      run('d3', '2026-12-12T09:00:00Z', 'cancelled'),
      run('d2', '2026-12-11T09:00:00Z', 'failed', 'Err 2'),
      run('d1', '2026-12-10T09:00:00Z', 'failed', 'Err 1'),
    ];
    const scheduled = evaluateJobFailureStreak(runs, { timezone: 'UTC', hasSchedule: true });
    expect(scheduled.consecutiveFailedDays).toBe(2);
    expect(scheduled.requiresConfirmation).toBe(false);

    const manual = evaluateJobFailureStreak(
      [
        run('d3', '2026-12-12T09:00:00Z', 'failed', 'Err 3'),
        run('d2', '2026-12-11T09:00:00Z', 'failed', 'Err 2'),
        run('d1', '2026-12-10T09:00:00Z', 'failed', 'Err 1'),
      ],
      { timezone: 'UTC', hasSchedule: false },
    );
    expect(manual.consecutiveFailedDays).toBe(3);
    expect(manual.requiresConfirmation).toBe(false);
  });
});
