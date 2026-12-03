/**
 * Short-lived in-memory caches for fixed-reader posts. Each server instance
 * keeps its own copy, so this only cuts repeat database work for chatty
 * readers; it never replaces the database as the source of truth.
 */
export class TtlCache<V> {
  private store = new Map<string, { value: V; expires: number }>();
  constructor(private ttlMs: number, private maxEntries = 500) {}

  get(key: string, now = Date.now()): V | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expires <= now) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: V, now = Date.now()): void {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expires: now + this.ttlMs });
  }
}

/** True at most once per interval for each key. */
export class Throttle {
  private last = new Map<string, number>();
  constructor(private intervalMs: number, private maxEntries = 1000) {}

  shouldRun(key: string, now = Date.now()): boolean {
    const prev = this.last.get(key);
    if (prev !== undefined && now - prev < this.intervalMs) return false;
    if (this.last.size >= this.maxEntries) this.last.clear();
    this.last.set(key, now);
    return true;
  }
}
