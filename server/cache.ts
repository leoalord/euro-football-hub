/**
 * In-memory stale-while-revalidate cache.
 *
 * Fresh hits return immediately. Expired entries are still served (up to
 * `staleMs`) while a single background refresh runs. Concurrent callers
 * share the same in-flight fetch so a cache miss never fans out.
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  invalidated?: boolean;
}

const store = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export function getCacheTTL(): number {
  const hour = new Date().getUTCHours();
  // Typical European match window (early kickoffs through late games)
  if (hour >= 10 && hour <= 23) {
    return 5 * 60 * 1000;
  }
  return 30 * 60 * 1000;
}

export function peekCache<T>(key: string): CacheEntry<T> | undefined {
  return store.get(key) as CacheEntry<T> | undefined;
}

export function forget(key: string): void {
  store.delete(key);
}

/** Bypass freshness until a successful read, preserving the original age and fallback on a failed read. */
export function invalidate(keys: string[]) {
  for (const key of keys) {
    const entry = store.get(key);
    if (entry) entry.invalidated = true;
    inflight.delete(key);
  }
}

export interface CachedOptions<T> {
  /** How long after TTL to keep serving stale data (default 1 hour). */
  staleMs?: number;
  /** Wait for expired source data before caching a new response built from it. */
  waitForRefresh?: boolean;
  /** If provided and returns false, the result is not stored (stale kept). */
  shouldCache?: (data: T) => boolean;
  /** Called only for a successful read that did not lose a race with a newer request. */
  onStore?: (data: T) => void;
}

export async function cached<T>(
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
  options: CachedOptions<T> = {},
): Promise<T> {
  const staleMs = options.staleMs ?? 60 * 60 * 1000;
  const now = Date.now();
  const entry = store.get(key) as CacheEntry<T> | undefined;

  if (entry && !entry.invalidated && now - entry.timestamp < ttlMs) {
    return entry.data;
  }

  // Past ttl + staleMs an entry is too old to pass off as current: callers get
  // the failure (or the empty result) and show the data as unavailable.
  const usableStale = () => !!entry && Date.now() - entry.timestamp < ttlMs + staleMs;

  const refresh = (): Promise<T> => {
    const existing = inflight.get(key) as Promise<T> | undefined;
    if (existing) return existing;

    // A scheduled check may supersede an in-flight request from before the deadline.
    const promise: Promise<T> = Promise.resolve().then(async () => {
      try {
        const data = await fetcher();
        const ok = !options.shouldCache || options.shouldCache(data);
        if (ok) {
          if (inflight.get(key) === promise) {
            store.set(key, { data, timestamp: Date.now() });
            options.onStore?.(data);
          }
          return data;
        }
        return usableStale() ? entry!.data : data;
      } catch (err) {
        if (usableStale()) {
          console.warn(`[cache] ${key}: fetch failed, serving stale data`);
          return entry!.data;
        }
        throw err;
      } finally {
        if (inflight.get(key) === promise) inflight.delete(key);
      }
    });

    inflight.set(key, promise);
    return promise;
  };

  if (!options.waitForRefresh && entry && !entry.invalidated && now - entry.timestamp < ttlMs + staleMs) {
    void refresh();
    return entry.data;
  }

  return refresh();
}

/**
 * Warm immediately, then refresh just before the current TTL expires so
 * visitors almost never wait on ESPN/Kalshi.
 */
export function startBackgroundRefresh(task: () => Promise<void>): void {
  const run = () =>
    task().catch((err) => console.error("[cache] background refresh failed:", err));

  const scheduleNext = () => {
    const delay = Math.max(60_000, getCacheTTL() - 60_000);
    const timer = setTimeout(() => {
      void run().finally(scheduleNext);
    }, delay);
    timer.unref?.();
  };

  const initial = setTimeout(() => {
    void run().finally(scheduleNext);
  }, 0);
  initial.unref?.();
}
