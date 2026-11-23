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
    { cryptoId: 5176, symbol: "XAUt", name: "Tether Gold", issuer: "Tether", price: 3622, marketCap: 1, volume24h: 1 },
    { cryptoId: 4705, symbol: "PAXG", name: "PAX Gold", issuer: "Paxos", price: 3624, marketCap: 1, volume24h: 1 },
    { cryptoId: 22492, symbol: "VNXAU", name: "VNX Gold", issuer: "VNX", price: 115.85, marketCap: 1, volume24h: 1 },
  ],
};

function fakeCmc(overrides: Partial<CmcClient> = {}): CmcClient & { readonly counts: { quotes: number; info: number } } {
  const counts = { quotes: 0, info: 0 };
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
    creditsUsed: () => 0,
    ...overrides,
  };
}

const holdingReader = (): ((chain: Chain) => ChainReader) => () => async () => ({
  holdings: [{ chainKey: "ethereum", contract: GRAM_CONTRACT, cryptoIds: [22492], amount: 31.1 }],
  failedContracts: [],
});

function service(cmc = fakeCmc(), now = () => 1_000) {
  return createService({ cmc, chains: [ETH], readerFor: () => holdingReader(), now, quoteTtlMs: 60_000, indexTtlMs: 86_400_000 });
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
    const result = await s.check({ kind: "symbol", symbol: "GOLD" });
    assert.equal(result.stale, true);
    assert.equal(result.asOf, new Date(0).toISOString());
  });

  it("rebuilds the address index when quotes list a wrapper it has not seen", async () => {
    let withNew = false;
    const extra = { cryptoId: 999, symbol: "NEWG", name: "New gold", issuer: "New", price: 3620, marketCap: 1, volume24h: 1 };
    const cmc = fakeCmc({
      fetchQuotes: async () => [withNew ? { ...gold, wrappers: [...gold.wrappers, extra] } : gold],
    });
    let t = 0;
    const s = service(cmc, () => t);
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    withNew = true;
    t = 120_000;
    await s.check({ kind: "wallet", owner: EVM_OWNER });
    assert.equal(cmc.counts.info, 2);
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
    });
    const result = await s.check({ kind: "wallet", owner: EVM_OWNER });
    assert.ok(result.kind === "wallet");
    if (result.kind !== "wallet") return;
    assert.equal(result.wallet.complete, false);
    assert.deepEqual(result.wallet.unread, [{ chainKey: "ethereum", reason: "rpc down" }]);
  });
});
