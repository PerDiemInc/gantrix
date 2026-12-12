import type { StreamEvent, TaskDetailDto } from '@gantrix/shared';

/**
 * Applies lightweight SSE event transitions directly to the in-memory TaskDetailDto so the UI
 * reflects status/approval updates immediately without waiting for a full HTTP round-trip.
 */
export function patchTaskFromEvent(task: TaskDetailDto, event: StreamEvent): TaskDetailDto {
  switch (event.type) {
    case 'task.status':
      return {
        ...task,
        status: event.status,
        ...(event.status === 'succeeded' ||
        event.status === 'failed' ||
        event.status === 'cancelled' ||
        event.status === 'needs_attention'
          ? { finishedAt: event.at }
          : {}),
      };
    case 'step.status': {
      let changed = false;
      const steps = task.steps.map((s) => {
        if (s.id !== event.stepId) return s;
        changed = true;
        return {
          ...s,
          status: event.status,
          attempt: event.attempt,
          ...(event.status === 'running' && !s.startedAt ? { startedAt: event.at } : {}),
          ...(event.status === 'succeeded' ||
          event.status === 'failed' ||
          event.status === 'cancelled'
            ? { finishedAt: event.at }
            : {}),
        };
      });
      return changed ? { ...task, steps } : task;
    }
    case 'approval.decided': {
      let changed = false;
      const approvals = task.approvals.map((a) => {
        if (a.id !== event.approvalId) return a;
        changed = true;
        return {
          ...a,
          status: event.approved ? ('approved' as const) : ('denied' as const),
          decidedAt: event.at,
          ...(event.answer ? { answer: event.answer } : {}),
        };
      });
      return changed ? { ...task, approvals } : task;
    }
    case 'task.team':
      return { ...task, agentIds: event.agentIds };
    default:
      return task;
  }
}

/**
 * High-frequency events (like individual tool calls and message delivery receipts) are already
 * rendered directly from the SSE `events` array and don't need a full `GET /api/tasks/:id` reload.
 */
export function shouldRefetchTask(event: StreamEvent): boolean {
  switch (event.type) {
    case 'step.tool_call':
    case 'user.message':
    case 'user.message_delivered':
    case 'site.checked':
      return false;
    case 'step.status':
      return (
        event.status === 'judging' ||
        event.status === 'succeeded' ||
        event.status === 'failed' ||
        event.status === 'awaiting_approval'
      );
    default:
      return true;
  }
}

/** Filters noisy per-tool events so the Projects list doesn't run 4 DB queries per tool call. */
export function shouldRefetchTaskList(event: StreamEvent): boolean {
  return (
    event.type === 'task.status' ||
    event.type === 'step.status' ||
    event.type === 'plan.created' ||
    event.type === 'approval.requested' ||
    event.type === 'approval.decided' ||
    event.type === 'task.updated'
  );
}
