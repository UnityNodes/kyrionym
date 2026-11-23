import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createCached } from "../src/app/cached.ts";

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("createCached", () => {
  it("loads once and serves the same value within the TTL", async () => {
    const c = clock();
    let loads = 0;
    const cached = createCached(async () => ++loads, { ttlMs: 1000, now: c.now });
    assert.equal((await cached.get()).value, 1);
    c.advance(999);
    assert.equal((await cached.get()).value, 1);
    assert.equal(loads, 1);
  });

  it("answers at once after the TTL and refreshes behind the answer", async () => {
    const c = clock();
    let loads = 0;
    const cached = createCached(async () => ++loads, { ttlMs: 1000, now: c.now });
    await cached.get();
    c.advance(1001);
    const first = await cached.get();
    assert.equal(first.value, 1);
    assert.equal(first.stale, false);
    await flush();
    assert.equal((await cached.get()).value, 2);
    assert.equal(loads, 2);
  });

  it("waits for the refresh when the value is older than the stale limit", async () => {
    const c = clock();
    let loads = 0;
    const cached = createCached(async () => ++loads, { ttlMs: 1000, now: c.now, maxStaleMs: 5000 });
    await cached.get();
    c.advance(6000);
    assert.equal((await cached.get()).value, 2);
  });

  it("shares one load between concurrent callers", async () => {
    let loads = 0;
    const cached = createCached(async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return loads;
    }, { ttlMs: 1000, now: () => 0 });
    const [a, b] = await Promise.all([cached.get(), cached.get()]);
    assert.equal(a.value, 1);
    assert.equal(b.value, 1);
    assert.equal(loads, 1);
  });

  it("serves the last good value marked stale when a reload fails", async () => {
    const c = clock();
    let fail = false;
    const cached = createCached(async () => {
      if (fail) throw new Error("cmc down");
      return "good";
    }, { ttlMs: 1000, now: c.now });
    await cached.get();
    fail = true;
    c.advance(2000);
    await cached.get();
    await flush();
    const result = await cached.get();
    assert.equal(result.value, "good");
    assert.equal(result.stale, true);
    assert.equal(result.fetchedAt, 0);
    assert.match(result.error ?? "", /cmc down/);
  });

  it("throws when the first load fails and does not remember the failure", async () => {
    let calls = 0;
    const cached = createCached(async () => {
      calls++;
      if (calls === 1) throw new Error("first");
      return "second";
    }, { ttlMs: 1000, now: () => 0, failureCooldownMs: 0 });
    await assert.rejects(cached.get(), /first/);
    assert.equal((await cached.get()).value, "second");
  });

  it("reports a fresh value as not stale", async () => {
    const cached = createCached(async () => 1, { ttlMs: 1000, now: () => 5 });
    const result = await cached.get();
    assert.equal(result.stale, false);
    assert.equal(result.fetchedAt, 5);
    assert.equal(result.error, null);
  });

  it("does not call upstream again during the cooldown after a failure", async () => {
    const c = clock();
    let loads = 0;
    let fail = false;
    const cached = createCached(async () => {
      loads++;
      if (fail) throw new Error("down");
      return "good";
    }, { ttlMs: 1000, now: c.now, failureCooldownMs: 500 });
    await cached.get();
    fail = true;
    c.advance(1500);
    await cached.get();
    c.advance(100);
    const second = await cached.get();
    assert.equal(loads, 2);
    assert.equal(second.stale, true);
    c.advance(500);
    await cached.get();
    assert.equal(loads, 3);
  });

  it("refuses to serve a value older than the stale limit", async () => {
    const c = clock();
    let fail = false;
    const cached = createCached(async () => {
      if (fail) throw new Error("down for days");
      return "good";
    }, { ttlMs: 1000, now: c.now, maxStaleMs: 10_000 });
    await cached.get();
    fail = true;
    c.advance(11_001);
    await assert.rejects(cached.get(), /down for days/);
  });

  it("does not call upstream during the cooldown even when nothing ever loaded", async () => {
    const c = clock();
    let loads = 0;
    const cached = createCached(async () => {
      loads++;
      throw new Error("never worked");
    }, { ttlMs: 1000, now: c.now, failureCooldownMs: 500 });
    await assert.rejects(cached.get(), /never worked/);
    c.advance(100);
    await assert.rejects(cached.get(), /never worked/);
    assert.equal(loads, 1);
    c.advance(500);
    await assert.rejects(cached.get(), /never worked/);
    assert.equal(loads, 2);
  });

  it("reloads on demand after invalidate", async () => {
    let loads = 0;
    const cached = createCached(async () => ++loads, { ttlMs: 1_000_000, now: () => 0 });
    await cached.get();
    cached.invalidate();
    assert.equal((await cached.get()).value, 2);
  });
});
