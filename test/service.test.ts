import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createService, parseQuery } from "../src/app/service.ts";
import type { CmcClient } from "../src/cmc/client.ts";
import type { Asset } from "../src/engine/types.ts";
import type { Chain, ChainReader } from "../src/wallet/types.ts";

const EVM_OWNER = "0x1111111111111111111111111111111111111111";
const ETH: Chain = { key: "ethereum", name: "Ethereum", kind: "evm", cmcPlatform: "Ethereum", rpc: "https://eth.example", chainId: 1 };
const GRAM_CONTRACT = "0xaaaa000000000000000000000000000000000001";

const gold: Asset = {
  rwaId: 1,
  symbol: "GOLD",
  name: "Gold",
  assetType: "commodity",
  cmcAverage: 3622,
  wrappers: [
    { cryptoId: 5176, symbol: "XAUt", name: "Tether Gold", issuer: "Tether", issuerId: "i-tether", price: 3622, marketCap: 1, volume24h: 1 },
    { cryptoId: 4705, symbol: "PAXG", name: "PAX Gold", issuer: "Paxos", issuerId: "i-paxos", price: 3624, marketCap: 1, volume24h: 1 },
    { cryptoId: 22492, symbol: "VNXAU", name: "VNX Gold", issuer: "VNX", issuerId: "i-vnx", price: 115.85, marketCap: 1, volume24h: 1 },
  ],
};

function fakeCmc(overrides: Partial<CmcClient> = {}): CmcClient & { readonly counts: { quotes: number; info: number; history: number } } {
  const counts = { quotes: 0, info: 0, history: 0 };
  return {
    counts,
    fetchTokenizedIds: async () => [1],
    fetchQuotes: async () => {
      counts.quotes++;
      return [gold];
    },
    fetchInfo: async () => {
      counts.info++;
      return { entries: [{ cryptoId: 22492, platform: "Ethereum", address: GRAM_CONTRACT }], rejectedIds: [7] };
    },
    fetchHistory: async () => {
      counts.history++;
      return new Map();
    },
    fetchRwaInfo: async (ids) => new Map(ids.map((id) => [id, { primaryExchange: "COMEX", cik: null, website: null, founded: null }])),
    fetchIssuers: async () => [
      { issuerId: "i-paxos", name: "Paxos", website: "https://paxos.com", numTokens: 1 },
      { issuerId: "i-vnx", name: "VNX", website: "https://vnx.li", numTokens: 1 },
      { issuerId: "i-tether", name: "Tether Holdings", website: null, numTokens: 2 },
    ],
    fetchIssuer: async (id) => ({ issuerId: id, name: "VNX", website: "https://vnx.li", tokens: [{ cryptoId: 22492, symbol: "VNXAU", name: "VNX Gold", rwaId: 1 }], hasMore: false }),
    creditsUsed: () => 0,
    ...overrides,
  };
}

const holdingReader = (): ((chain: Chain) => ChainReader) => () => async () => ({
  holdings: [{ chainKey: "ethereum", contract: GRAM_CONTRACT, cryptoIds: [22492], amount: 31.1 }],
  failedContracts: [],
});

function service(cmc = fakeCmc(), now = () => 1_000) {
  return createService({ cmc, chains: [ETH], readerFor: () => holdingReader(), now, quoteTtlMs: 60_000, indexTtlMs: 86_400_000, historyTtlMs: 86_400_000 });
}

describe("parseQuery", () => {
  it("reads an EVM address, a Solana address and a symbol", () => {
    assert.deepEqual(parseQuery(` ${EVM_OWNER} `), { kind: "wallet", owner: EVM_OWNER });
    assert.deepEqual(parseQuery("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"), { kind: "wallet", owner: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM" });
    assert.deepEqual(parseQuery("nflxon"), { kind: "symbol", symbol: "NFLXON" });
    assert.deepEqual(parseQuery("BRK.B"), { kind: "symbol", symbol: "BRK.B" });
  });

  it("refuses empty, long or odd input", () => {
    assert.equal(parseQuery(""), null);
    assert.equal(parseQuery("   "), null);
    assert.equal(parseQuery("A".repeat(65)), null);
    assert.equal(parseQuery("<script>"), null);
    assert.equal(parseQuery("0x12"), null);
  });
});

describe("createService", () => {
  it("answers a symbol with the asset and every wrapper verdict", async () => {
    const result = await service().check({ kind: "symbol", symbol: "VNXAU" });
    assert.equal(result.kind, "symbol");
    if (result.kind !== "symbol") return;
    assert.equal(result.assets.length, 1);
    const vnxau = result.assets[0]?.wrappers.find((w) => w.symbol === "VNXAU");
    assert.equal(vnxau?.verdict, "DIFFERENT_UNIT");
    assert.equal(vnxau?.unit?.label, "grams per troy ounce");
    assert.equal(result.asOf, new Date(1_000).toISOString());
    assert.equal(result.stale, false);
  });

  it("answers an unknown symbol with no assets", async () => {
    const result = await service().check({ kind: "symbol", symbol: "NOPE" });
    assert.ok(result.kind === "symbol" && result.assets.length === 0);
  });

  it("answers a wallet with positions, coverage and what it could not check", async () => {
    const result = await service().check({ kind: "wallet", owner: EVM_OWNER });
    assert.equal(result.kind, "wallet");
    if (result.kind !== "wallet") return;
    assert.equal(result.wallet.positions.length, 1);
    const [position] = result.wallet.positions;
    assert.equal(position?.verdict, "DIFFERENT_UNIT");
    assert.equal(position?.assetSymbol, "GOLD");
    assert.ok(position?.inConsensusUnits !== null && Math.abs((position?.inConsensusUnits ?? 0) - 0.994) < 0.01);
    assert.deepEqual(result.wallet.chainsRead, ["ethereum"]);
    assert.equal(result.wallet.complete, true);
    assert.equal(result.wallet.notChecked.rejectedIds, 1);
  });

  it("reuses quotes and the address index across requests", async () => {
    const cmc = fakeCmc();
    const s = service(cmc);
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    await s.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(cmc.counts.quotes, 1);
    assert.equal(cmc.counts.info, 1);
  });

  it("warms quotes and the address index ahead of the first request", async () => {
    const cmc = fakeCmc();
    const s = service(cmc);
    await s.warm();
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    assert.equal(cmc.counts.quotes, 1);
    assert.equal(cmc.counts.info, 1);
  });

  it("serves the last quotes marked stale when CMC fails", async () => {
    let t = 0;
    let down = false;
    const cmc = fakeCmc({
      fetchQuotes: async () => {
        if (down) throw new Error("CMC error 500");
        return [gold];
      },
    });
    const s = service(cmc, () => t);
    await s.check({ kind: "symbol", symbol: "GOLD" });
    down = true;
    t = 120_000;
    await s.check({ kind: "symbol", symbol: "GOLD" });
    await new Promise((r) => setImmediate(r));
    const result = await s.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.stale, true);
    assert.equal(result.asOf, new Date(0).toISOString());
  });

  it("rebuilds the address index when quotes list a wrapper it has not seen", async () => {
    let withNew = false;
    const extra = { cryptoId: 999, symbol: "NEWG", name: "New gold", issuer: "New", issuerId: null, price: 3620, marketCap: 1, volume24h: 1 };
    const cmc = fakeCmc({
      fetchQuotes: async () => [withNew ? { ...gold, wrappers: [...gold.wrappers, extra] } : gold],
    });
    let t = 0;
    const s = service(cmc, () => t);
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    withNew = true;
    t = 120_000;
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    await new Promise((r) => setImmediate(r));
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    assert.equal(cmc.counts.info, 2);
  });

  it("uses price history to call a swinging wrapper unreliable", async () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const cmc = fakeCmc({
      fetchHistory: async () =>
        new Map([
          [5176, days.map((day) => ({ day, close: 3622 }))],
          [4705, days.map((day) => ({ day, close: 3624 }))],
          [22492, days.map((day, i) => ({ day, close: i % 2 === 0 ? 116 : 400 }))],
        ]),
    });
    const result = await service(cmc).check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.historyDays, 30);
    assert.ok(result.kind === "symbol");
    if (result.kind !== "symbol") return;
    assert.equal(result.assets[0]?.wrappers.find((w) => w.symbol === "VNXAU")?.verdict, "UNRELIABLE_PRICE");
  });

  it("keeps serving the last history marked stale when a refresh fails hours later", async () => {
    let t = 0;
    let down = false;
    const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const cmc = fakeCmc({
      fetchHistory: async () => {
        if (down) throw new Error("ohlcv down");
        return new Map([[5176, days.map((day) => ({ day, close: 3622 }))], [4705, days.map((day) => ({ day, close: 3624 }))]]);
      },
    });
    const s = createService({ cmc, chains: [ETH], readerFor: () => holdingReader(), now: () => t, quoteTtlMs: 60_000, indexTtlMs: 86_400_000, historyTtlMs: 6 * 3_600_000 });
    await s.check({ kind: "symbol", symbol: "GOLD" });
    down = true;
    t = 7 * 3_600_000;
    await s.check({ kind: "symbol", symbol: "GOLD" });
    await new Promise((r) => setImmediate(r));
    const result = await s.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.historyDays, 30);
    assert.equal(result.stale, true);
  });

  it("does not ask RWA info again for an asset CMC returned nothing for", async () => {
    let calls = 0;
    const cmc = fakeCmc({
      fetchRwaInfo: async () => {
        calls++;
        return new Map();
      },
    });
    const s = service(cmc);
    await s.check({ kind: "symbol", symbol: "GOLD" });
    await s.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(calls, 1);
  });

  it("still answers without history when the history call fails, and says so", async () => {
    const cmc = fakeCmc({ fetchHistory: async () => Promise.reject(new Error("403")) });
    const result = await service(cmc).check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.historyDays, null);
    assert.ok(result.kind === "symbol" && result.assets.length === 1);
  });

  it("asks history only for wrappers that have priced peers", async () => {
    let asked: readonly number[] = [];
    const lonely: Asset = { ...gold, rwaId: 2, symbol: "LONE", wrappers: [{ ...gold.wrappers[0]!, cryptoId: 77 }] };
    const cmc = fakeCmc({
      fetchQuotes: async () => [gold, lonely],
      fetchHistory: async (ids) => {
        asked = ids;
        return new Map();
      },
    });
    await service(cmc).check({ kind: "symbol", symbol: "GOLD" });
    assert.deepEqual([...asked].sort((a, b) => a - b), [4705, 5176, 22492]);
  });

  it("attaches the listing facts of the underlying to a symbol answer", async () => {
    const result = await service().check({ kind: "symbol", symbol: "GOLD" });
    assert.ok(result.kind === "symbol");
    if (result.kind !== "symbol") return;
    assert.equal(result.assets[0]?.underlying?.primaryExchange, "COMEX");
  });

  it("answers without listing facts when RWA info fails", async () => {
    const cmc = fakeCmc({ fetchRwaInfo: async () => Promise.reject(new Error("down")) });
    const result = await service(cmc).check({ kind: "symbol", symbol: "GOLD" });
    assert.ok(result.kind === "symbol");
    if (result.kind !== "symbol") return;
    assert.equal(result.assets[0]?.underlying, null);
  });

  it("scores every issuer by the verdicts of its wrappers", async () => {
    const scorecard = await service().issuers();
    const vnx = scorecard.issuers.find((i) => i.issuerId === "i-vnx");
    assert.equal(vnx?.verdicts.DIFFERENT_UNIT, 1);
    assert.equal(vnx?.flagged, 0);
    const paxos = scorecard.issuers.find((i) => i.issuerId === "i-paxos");
    assert.equal(paxos?.flagged, 0);
    assert.equal(scorecard.issuers[0]?.issuerId, "i-vnx");
  });

  it("shows one issuer with each of its tokens and their verdicts", async () => {
    const detail = await service().issuer("i-vnx");
    assert.equal(detail?.name, "VNX");
    assert.equal(detail?.tokens[0]?.verdict, "DIFFERENT_UNIT");
    assert.equal(detail?.tokens[0]?.assetSymbol, "GOLD");
  });

  it("does not call CMC for an issuer id it does not know", async () => {
    let asked = 0;
    const cmc = fakeCmc({
      fetchIssuer: async () => {
        asked++;
        throw new Error("should not be called");
      },
    });
    assert.equal(await service(cmc).issuer("deadbeef"), null);
    assert.equal(asked, 0);
  });

  it("summarises the whole universe for the page", async () => {
    const summary = await service().summary();
    assert.equal(summary.assets, 1);
    assert.equal(summary.wrappers, 3);
    assert.equal(summary.verdicts.DIFFERENT_UNIT, 1);
    assert.equal(summary.historyDays, 30);
    assert.equal(summary.evmChains, 1);
    assert.equal(summary.solana, false);
  });

  it("returns daily closes for the asked wrappers from the history it already holds", async () => {
    const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    let loads = 0;
    const cmc = fakeCmc({
      fetchHistory: async () => {
        loads++;
        return new Map([[22492, days.map((day) => ({ day, close: 116 }))], [5176, days.map((day) => ({ day, close: 3622 }))]]);
      },
    });
    const s = service(cmc);
    const result = await s.series([22492, 5176, 999]);
    assert.equal(result.series["22492"]?.length, 30);
    assert.equal(result.series["999"], undefined);
    await s.series([22492]);
    assert.equal(loads, 1);
  });

  it("treats an empty quotes answer as a failure, not as no assets", async () => {
    const s = service(fakeCmc({ fetchQuotes: async () => [] }));
    await assert.rejects(s.check({ kind: "symbol", symbol: "GOLD" }), /no assets/);
  });

  it("marks a wallet read incomplete when a chain fails", async () => {
    const s = createService({
      cmc: fakeCmc(),
      chains: [ETH],
      readerFor: () => () => async () => Promise.reject(new Error("rpc down")),
      now: () => 0,
      quoteTtlMs: 60_000,
      indexTtlMs: 60_000,
      historyTtlMs: 60_000,
    });
    const result = await s.check({ kind: "wallet", owner: EVM_OWNER });
    assert.ok(result.kind === "wallet");
    if (result.kind !== "wallet") return;
    assert.equal(result.wallet.complete, false);
    assert.deepEqual(result.wallet.unread, [{ chainKey: "ethereum", reason: "rpc down" }]);
  });
});
