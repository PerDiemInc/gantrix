import type { ModelProvider } from '@gantrix/shared';

export type ConcurrencyBucket = 'local' | 'gemini' | 'openai' | 'anthropic' | 'cli' | 'http';

export function bucketForProvider(provider?: ModelProvider): ConcurrencyBucket {
  if (!provider || provider === 'ollama') return 'local';
  if (provider === 'gemini') return 'gemini';
  if (provider === 'openai') return 'openai';
  if (provider === 'anthropic') return 'anthropic';
  if (provider === 'claude-code' || provider === 'codex') return 'cli';
  return 'http';
}

/**
 * Per-provider concurrency limiter so local Ollama stays strictly within GPU slot limits while
 * remote cloud providers (Gemini, ChatGPT, Claude) execute parallel DAG steps without queueing
 * behind local GPU slots.
 */
export class ProviderConcurrencyPool {
  #localLimit: number;
  readonly #active = new Map<ConcurrencyBucket, number>();
  readonly #waiters = new Map<ConcurrencyBucket, (() => void)[]>();

  constructor(localLimit: number) {
    this.#localLimit = Math.max(1, localLimit);
  }

  setLocalLimit(n: number): void {
    this.#localLimit = Math.max(1, n);
    this.#drain('local');
  }

  limitFor(bucket: ConcurrencyBucket): number {
    if (bucket === 'local') return this.#localLimit;
    if (bucket === 'cli') return Math.max(this.#localLimit, 4);
    return Math.max(this.#localLimit * 3, 6);
  }

  async acquire(provider?: ModelProvider): Promise<() => void> {
    const bucket = bucketForProvider(provider);
    const limit = this.limitFor(bucket);
    const active = this.#active.get(bucket) ?? 0;
    if (active < limit) {
      this.#active.set(bucket, active + 1);
      return this.#releaseFn(bucket);
    }
    await new Promise<void>((resolve) => {
      const queue = this.#waiters.get(bucket) ?? [];
      queue.push(resolve);
      this.#waiters.set(bucket, queue);
    });
    return this.#releaseFn(bucket);
  }

  #releaseFn(bucket: ConcurrencyBucket): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.#active.get(bucket) ?? 1;
      this.#active.set(bucket, Math.max(0, cur - 1));
      this.#drain(bucket);
    };
  }

  #drain(bucket: ConcurrencyBucket): void {
    const queue = this.#waiters.get(bucket);
    if (!queue?.length) return;
    const limit = this.limitFor(bucket);
    while (queue.length && (this.#active.get(bucket) ?? 0) < limit) {
      this.#active.set(bucket, (this.#active.get(bucket) ?? 0) + 1);
      const next = queue.shift();
      next?.();
    }
    if (!queue.length) this.#waiters.delete(bucket);
  }
}
