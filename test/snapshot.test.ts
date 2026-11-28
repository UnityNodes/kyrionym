import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historyCodec, quotesCodec } from "../src/app/codecs.ts";
import { createCached } from "../src/app/cached.ts";
import { createService } from "../src/app/service.ts";
import { createFileSnapshots, decodeSnapshot, type SnapshotStore } from "../src/app/snapshot.ts";
import type { Asset, PriceHistory } from "../src/engine/types.ts";
import type { CmcClient } from "../src/cmc/client.ts";

const gold: Asset = {
  rwaId: 1,
  symbol: "GOLD",
  name: "Gold",
  assetType: "commodity",
  cmcAverage: 3622,
  wrappers: [
    { cryptoId: 5176, symbol: "XAUt", name: "Tether Gold", issuer: "Tether", issuerId: "i-tether", price: 3622, marketCap: 1, volume24h: 1 },
    { cryptoId: 4705, symbol: null, name: null, issuer: null, issuerId: null, price: null, marketCap: null, volume24h: null },
  ],
};

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "kyrionym-snap-"));
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("snapshot codecs", () => {
  it("round-trips quotes and history", () => {
    const history: PriceHistory = new Map([[5176, [{ day: "2026-11-01", close: 3622 }]]]);
    assert.deepEqual(quotesCodec.decode(JSON.parse(JSON.stringify(quotesCodec.encode([gold])))), [gold]);
    assert.deepEqual(historyCodec.decode(JSON.parse(JSON.stringify(historyCodec.encode(history)))), history);
  });

  it("rejects shapes that are not what was written", () => {
    assert.equal(quotesCodec.decode([]), null);
    assert.equal(quotesCodec.decode([{ ...gold, rwaId: "1" }]), null);
    assert.equal(quotesCodec.decode([{ ...gold, wrappers: [{ cryptoId: 1 }] }]), null);
    assert.equal(historyCodec.decode([[5176, [{ day: "2026-11-01", close: "x" }]]]), null);
    assert.equal(historyCodec.decode({}), null);
    assert.equal(decodeSnapshot({ value: [gold] }, quotesCodec), null);
    assert.equal(decodeSnapshot({ fetchedAt: Number.NaN, value: [gold] }, quotesCodec), null);
  });
});

describe("createFileSnapshots", () => {
  it("writes a snapshot and reads it back", async () => {
    const store = createFileSnapshots(tempDir(), () => undefined);
    await store.write("quotes", quotesCodec, { value: [gold], fetchedAt: 42 });
    assert.deepEqual(store.read("quotes", quotesCodec), { value: [gold], fetchedAt: 42 });
  });

  it("returns null without logging when there is no file yet", () => {
    const lines: string[] = [];
    assert.equal(createFileSnapshots(tempDir(), (l) => lines.push(l)).read("quotes", quotesCodec), null);
    assert.deepEqual(lines, []);
  });

  it("ignores and logs a corrupt or foreign file", () => {
    const dir = tempDir();
    const lines: string[] = [];
    const store = createFileSnapshots(dir, (l) => lines.push(l));
    writeFileSync(join(dir, "quotes.json"), "{not json");
    writeFileSync(join(dir, "history.json"), JSON.stringify({ fetchedAt: 1, value: "nope" }));
    assert.equal(store.read("quotes", quotesCodec), null);
    assert.equal(store.read("history", historyCodec), null);
    assert.equal(lines.length, 2);
  });

  it("refuses a name that could leave the directory", async () => {
    const store = createFileSnapshots(tempDir(), () => undefined);
    await assert.rejects(store.write("../x", quotesCodec, { value: [gold], fetchedAt: 1 }));
  });
});

describe("createCached with a snapshot", () => {
  it("starts from the initial value and reports every fresh load", async () => {
    const saved: number[] = [];
    const cached = createCached(async () => 2, { ttlMs: 1000, now: () => 5000, initial: { value: 1, fetchedAt: 0 }, maxStaleMs: 10_000, onFresh: (g) => saved.push(g.value) });
    assert.equal((await cached.get()).value, 1);
    await flush();
    assert.equal((await cached.get()).value, 2);
    assert.deepEqual(saved, [2]);
  });
});

describe("createService with snapshots", () => {
  function memoryStore(): SnapshotStore & { readonly files: Map<string, unknown> } {
    const files = new Map<string, unknown>();
    return {
      files,
      read: (name, codec) => decodeSnapshot(files.get(name), codec),
      write: async (name, codec, s) => {
        files.set(name, JSON.parse(JSON.stringify({ fetchedAt: s.fetchedAt, value: codec.encode(s.value) })));
      },
    };
  }

  function cmc(down: () => boolean): CmcClient {
    const fail = <T>(v: T): Promise<T> => (down() ? Promise.reject(new Error("1006")) : Promise.resolve(v));
    return {
      fetchTokenizedIds: async () => fail([1]),
      fetchQuotes: async () => fail([gold]),
      fetchInfo: async () => fail({ entries: [], rejectedIds: [] }),
      fetchHistory: async () => fail(new Map([[5176, [{ day: "2026-11-01", close: 3622 }]]])),
      fetchRwaInfo: async () => new Map(),
      fetchIssuers: async () => [],
      fetchIssuer: async () => Promise.reject(new Error("unused")),
      creditsUsed: () => 0,
    };
  }

  it("answers from the saved snapshot after a restart when CMC refuses, marked stale", async () => {
    const store = memoryStore();
    const deps = { chains: [], readerFor: () => () => async () => ({ holdings: [], failedContracts: [] }), quoteTtlMs: 60_000, indexTtlMs: 86_400_000, historyTtlMs: 86_400_000, snapshots: store };
    const first = createService({ ...deps, cmc: cmc(() => false), now: () => 1_000 });
    await first.check({ kind: "symbol", symbol: "GOLD" });
    await flush();
    assert.ok(store.files.has("quotes") && store.files.has("history"));

    const later = 10 * 86_400_000;
    const restarted = createService({ ...deps, cmc: cmc(() => true), now: () => later });
    await restarted.check({ kind: "symbol", symbol: "GOLD" });
    await flush();
    const result = await restarted.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.stale, true);
    assert.equal(result.asOf, new Date(1_000).toISOString());
    assert.equal(result.historyDays, 30);
    assert.ok(result.kind === "symbol" && result.assets.length === 1);
  });
});
