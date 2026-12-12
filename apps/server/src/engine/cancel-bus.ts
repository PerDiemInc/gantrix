import { Redis } from 'ioredis';

const CANCEL_CHANNEL = 'gantrix:task-cancel';

export interface CancelBus {
  publish(taskId: string): Promise<void>;
  subscribe(taskId: string, onCancel: () => void): () => void;
  close(): Promise<void>;
}

/**
 * Lightweight Valkey/Redis Pub-Sub cancellation bus so Stop/Cancel reaches running steps
 * immediately without hammering Postgres every 3 seconds per active step.
 */
export function createCancelBus(redisUrl: string): CancelBus {
  const pub = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  const sub = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  const listeners = new Map<string, Set<() => void>>();

  sub.on('message', (channel, taskId) => {
    if (channel !== CANCEL_CHANNEL) return;
    const set = listeners.get(taskId);
    if (!set) return;
    for (const fn of set) fn();
  });
  sub.on('error', () => {});
  pub.on('error', () => {});
  void sub.subscribe(CANCEL_CHANNEL).catch(() => {});

  return {
    publish: async (taskId: string) => {
      await pub.publish(CANCEL_CHANNEL, taskId).catch(() => {});
    },
    subscribe: (taskId: string, onCancel: () => void) => {
      const set = listeners.get(taskId) ?? new Set();
      set.add(onCancel);
      listeners.set(taskId, set);
      return () => {
        set.delete(onCancel);
        if (!set.size) listeners.delete(taskId);
      };
    },
    close: async () => {
      listeners.clear();
      await Promise.all([
        sub.quit().catch(() => sub.disconnect()),
        pub.quit().catch(() => pub.disconnect()),
      ]);
    },
  };
}
