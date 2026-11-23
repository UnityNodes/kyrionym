import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAddressIndex } from "../src/wallet/address-index.ts";
import { detectOwnerKind, readWallet } from "../src/wallet/read.ts";
import { parseSolanaTokenAccounts } from "../src/wallet/solana.ts";
import { toHoldings } from "../src/wallet/evm.ts";
import type { Chain, ChainRead, ChainReader } from "../src/wallet/types.ts";

const EVM_OWNER = "0x1111111111111111111111111111111111111111";
const SOL_OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";

const CHAINS: readonly Chain[] = [
  { key: "ethereum", name: "Ethereum", kind: "evm", cmcPlatform: "Ethereum", rpc: "https://eth.example", chainId: 1 },
  { key: "base", name: "Base", kind: "evm", cmcPlatform: "Base", rpc: "https://base.example", chainId: 8453 },
  { key: "solana", name: "Solana", kind: "solana", cmcPlatform: "Solana", rpc: "https://sol.example", chainId: null },
];

const index = buildAddressIndex(
  [
    { cryptoId: 38032, platform: "Ethereum", address: "0xAAAA000000000000000000000000000000000001" },
    { cryptoId: 38032, platform: "Base", address: "0xBBBB000000000000000000000000000000000002" },
    { cryptoId: 40131, platform: "Solana", address: "Xsw2uU1i8tHjbgstUbtt3m6kg7BS7AgG5aj8z7ddmmN" },
  ],
  CHAINS,
);

describe("detectOwnerKind", () => {
  it("tells an EVM address from a Solana address", () => {
    assert.equal(detectOwnerKind(EVM_OWNER), "evm");
    assert.equal(detectOwnerKind(SOL_OWNER), "solana");
  });

  it("rejects anything else", () => {
    assert.equal(detectOwnerKind("0x123"), null);
    assert.equal(detectOwnerKind("not an address"), null);
    assert.equal(detectOwnerKind("0OIl0OIl0OIl0OIl0OIl0OIl0OIl0OIl"), null);
  });
});

describe("toHoldings", () => {
  it("scales balances by decimals and drops zero balances", () => {
    const holdings = toHoldings("ethereum", ["0xa", "0xb", "0xc"], [10n ** 18n * 3n, 0n, 1500000n], [18, 18, 6], index);
    assert.deepEqual(
      holdings.map((h) => [h.contract, h.amount]),
      [
        ["0xa", 3],
        ["0xc", 1.5],
      ],
    );
  });

  it("does not guess decimals it could not read", () => {
    assert.throws(() => toHoldings("ethereum", ["0xa"], [5n], [null], index), /decimals/);
  });
});

describe("parseSolanaTokenAccounts", () => {
  it("reads mint and amount from a jsonParsed response and drops empty accounts", () => {
    const body = {
      jsonrpc: "2.0",
      result: {
        value: [
          { account: { data: { parsed: { info: { mint: "MintA", tokenAmount: { amount: "2500000", decimals: 6, uiAmountString: "2.5" } } } } } },
          { account: { data: { parsed: { info: { mint: "MintB", tokenAmount: { amount: "0", decimals: 6, uiAmountString: "0" } } } } } },
        ],
      },
    };
    assert.deepEqual(parseSolanaTokenAccounts(body), [{ mint: "MintA", amount: 2.5, rawAmount: 2.5 }]);
  });

  it("keeps the raw amount apart when the token scales what wallets display", () => {
    const body = { jsonrpc: "2.0", result: { value: [{ account: { data: { parsed: { info: { mint: "Scaled", tokenAmount: { amount: "1000000", decimals: 6, uiAmountString: "8" } } } } } }] } };
    assert.deepEqual(parseSolanaTokenAccounts(body), [{ mint: "Scaled", amount: 8, rawAmount: 1 }]);
  });

  it("throws on a JSON-RPC error", () => {
    assert.throws(() => parseSolanaTokenAccounts({ jsonrpc: "2.0", error: { code: -32602, message: "Invalid param" } }), /Invalid param/);
  });
});

describe("readWallet", () => {
  const empty: ChainRead = { holdings: [], failedContracts: [] };
  const readers = (overrides: Partial<Record<string, ChainReader>> = {}): ((chain: Chain) => ChainReader) => (chain) =>
    overrides[chain.key] ??
    (async () => (chain.key === "ethereum" ? { holdings: [{ chainKey: "ethereum", contract: "0xaaaa000000000000000000000000000000000001", cryptoIds: [38032], amount: 2 }], failedContracts: [] } : empty));

  it("reads every EVM chain for an EVM owner and none of the others", async () => {
    const seen: string[] = [];
    const result = await readWallet(EVM_OWNER, index, CHAINS, (chain) => async () => {
      seen.push(chain.key);
      return empty;
    });
    assert.deepEqual(seen.sort(), ["base", "ethereum"]);
    assert.equal(result.kind, "evm");
  });

  it("collects holdings across chains", async () => {
    const result = await readWallet(EVM_OWNER, index, CHAINS, readers());
    assert.equal(result.holdings.length, 1);
    assert.deepEqual(result.unread, []);
  });

  it("reports a chain that failed instead of dropping it", async () => {
    const result = await readWallet(EVM_OWNER, index, CHAINS, readers({ base: async () => Promise.reject(new Error("rpc down")) }));
    assert.deepEqual(result.unread, [{ chainKey: "base", reason: "rpc down" }]);
    assert.equal(result.holdings.length, 1);
  });

  it("skips chains where no wrapper lives", async () => {
    const sparse = buildAddressIndex([{ cryptoId: 1, platform: "Ethereum", address: "0xAAAA000000000000000000000000000000000001" }], CHAINS);
    const seen: string[] = [];
    const result = await readWallet(EVM_OWNER, sparse, CHAINS, (chain) => async () => {
      seen.push(chain.key);
      return empty;
    });
    assert.deepEqual(seen, ["ethereum"]);
    assert.deepEqual(result.skipped, ["base"]);
  });

  it("reads nothing and says so when every chain fails", async () => {
    const result = await readWallet(EVM_OWNER, index, CHAINS, () => async () => Promise.reject(new Error("down")));
    assert.deepEqual(result.chainsRead, []);
    assert.equal(result.unread.length, 2);
  });

  it("reports a reader that throws before it starts as an unread chain", async () => {
    const result = await readWallet(EVM_OWNER, index, CHAINS, (chain) => {
      if (chain.key === "base") throw new Error("bad config");
      return readers()(chain);
    });
    assert.deepEqual(result.unread, [{ chainKey: "base", reason: "bad config" }]);
  });

  it("passes on contracts whose balance call failed", async () => {
    const result = await readWallet(EVM_OWNER, index, CHAINS, readers({ base: async () => ({ holdings: [], failedContracts: ["0xbbbb000000000000000000000000000000000002"] }) }));
    assert.deepEqual(result.failedContracts, [{ chainKey: "base", contract: "0xbbbb000000000000000000000000000000000002" }]);
  });

  it("rejects an address it cannot read", async () => {
    await assert.rejects(readWallet("hello", index, CHAINS, readers()), /address/);
  });
});
