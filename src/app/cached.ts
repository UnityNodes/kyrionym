export interface CachedValue<T> {
  readonly value: T;
  readonly fetchedAt: number;
  readonly stale: boolean;
  readonly error: string | null;
}

export interface Cached<T> {
  readonly get: () => Promise<CachedValue<T>>;
  readonly invalidate: () => void;
}

export interface CachedOptions {
  readonly ttlMs: number;
  readonly now: () => number;
  readonly failureCooldownMs?: number;
  readonly maxStaleMs?: number;
}

interface Good<T> {
  readonly value: T;
  readonly fetchedAt: number;
}

interface Failure {
  readonly at: number;
  readonly error: unknown;
}

const DEFAULT_COOLDOWN_MS = 30_000;
const DEFAULT_MAX_STALE_MS = 60 * 60 * 1000;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createCached<T>(load: () => Promise<T>, options: CachedOptions): Cached<T> {
  const { ttlMs, now } = options;
  const cooldownMs = options.failureCooldownMs ?? DEFAULT_COOLDOWN_MS;
  const maxStaleMs = options.maxStaleMs ?? DEFAULT_MAX_STALE_MS;
  let good: Good<T> | null = null;
  let failure: Failure | null = null;
  let inflight: Promise<CachedValue<T>> | null = null;
  let invalidated = false;

  function staleOrThrow(error: unknown): CachedValue<T> {
    if (good === null || now() - good.fetchedAt > maxStaleMs) throw error;
    return { ...good, stale: true, error: message(error) };
  }

  async function refresh(): Promise<CachedValue<T>> {
    try {
      const value = await load();
      good = { value, fetchedAt: now() };
      failure = null;
      invalidated = false;
      return { ...good, stale: false, error: null };
    } catch (error) {
      failure = { at: now(), error };
      return staleOrThrow(error);
    } finally {
      inflight = null;
    }
  }

  return {
    get: () => {
      if (good !== null && !invalidated && now() - good.fetchedAt < ttlMs) return Promise.resolve({ ...good, stale: false, error: null });
      if (failure !== null && good !== null && now() - failure.at < cooldownMs) {
        const pending = failure;
        return new Promise((resolve) => resolve(staleOrThrow(pending.error)));
      }
      inflight ??= refresh();
      return inflight;
    },
    invalidate: () => {
      invalidated = true;
    },
  };
}
