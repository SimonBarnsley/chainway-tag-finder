import { describe, it, expect } from "vitest";
import { Throttle, TtlCache } from "./reader-request-cache";

describe("reader last-seen throttle", () => {
  it("allows one update per 30 seconds per reader", () => {
    const t = new Throttle(30_000);
    expect(t.shouldRun("a", 0)).toBe(true);
    expect(t.shouldRun("a", 29_999)).toBe(false);
    expect(t.shouldRun("b", 1)).toBe(true);
    expect(t.shouldRun("a", 30_000)).toBe(true);
  });
});

describe("reader settings cache", () => {
  it("expires entries after the TTL", () => {
    const c = new TtlCache<string>(60_000);
    c.set("k", "v", 0);
    expect(c.get("k", 59_999)).toBe("v");
    expect(c.get("k", 60_000)).toBeUndefined();
  });
});
