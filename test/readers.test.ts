import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAddressIndex } from "../src/wallet/address-index.ts";
import { createEvmChainReader, type BalanceSource } from "../src/wallet/evm.ts";
import { createSolanaReader } from "../src/wallet/solana.ts";
import type { Chain } from "../src/wallet/types.ts";

const OWNER = "0x1111111111111111111111111111111111111111";
const ETH: Chain = { key: "ethereum", name: "Ethereum", kind: "evm", cmcPlatform: "Ethereum", rpc: "https://eth.example", chainId: 1 };
const SOL: Chain = { key: "solana", name: "Solana", kind: "solana", cmcPlatform: "Solana", rpc: "https://sol.example", chainId: null };
const A = "0xaaaa000000000000000000000000000000000001";
const B = "0xbbbb000000000000000000000000000000000002";
const C = "0xcccc000000000000000000000000000000000003";
const MINT = "Xsw2uU1i8tHjbgstUbtt3m6kg7BS7AgG5aj8z7ddmmN";

const index = buildAddressIndex(
  [
    { cryptoId: 1, platform: "Ethereum", address: A },
    { cryptoId: 2, platform: "Ethereum", address: B },
    { cryptoId: 3, platform: "Ethereum", address: C },
    { cryptoId: 40131, platform: "Solana", address: MINT },
  ],
  [ETH, SOL],
);

function source(balances: readonly (bigint | null)[], decimalsByToken: Readonly<Record<string, number | null>>): BalanceSource & { readonly asked: string[][] } {
  const asked: string[][] = [];
  return {
    asked,
    balances: async () => balances,
    decimals: async (tokens) => {
      asked.push([...tokens]);
      return tokens.map((t) => decimalsByToken[t] ?? null);
    },
  };
}

describe("createEvmChainReader", () => {
  it("asks decimals only for held tokens and lines them up with the right contract", async () => {
    const src = source([0n, 25n * 10n ** 5n, 3n * 10n ** 18n], { [B]: 6, [C]: 18 });
    const read = await createEvmChainReader(ETH, index, src)(OWNER, [A, B, C]);
    assert.deepEqual(src.asked, [[B, C]]);
    assert.deepEqual(read.holdings.map((h) => [h.contract, h.cryptoIds, h.amount]), [
      [B, [2], 2.5],
      [C, [3], 3],
    ]);
    assert.deepEqual(read.failedContracts, []);
  });

  it("reports contracts whose balance call failed", async () => {
    const read = await createEvmChainReader(ETH, index, source([null, 5n, 0n], { [B]: 0 }))(OWNER, [A, B, C]);
    assert.deepEqual(read.failedContracts, [A]);
    assert.equal(read.holdings.length, 1);
  });

  it("fails the chain when every balance call failed", async () => {
    await assert.rejects(createEvmChainReader(ETH, index, source([null, null, null], {}))(OWNER, [A, B, C]), /every balanceOf call failed/);
  });

  it("fails the chain when a held token has unreadable decimals", async () => {
    await assert.rejects(createEvmChainReader(ETH, index, source([1n, 0n, 0n], {}))(OWNER, [A, B, C]), /decimals/);
  });
});

function solanaAccount(mint: string, amount: string, ui: string) {
  return { account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals: 6, uiAmountString: ui } } } } } };
}

describe("createSolanaReader", () => {
  it("queries both token programs, keeps only indexed mints and sums accounts of one mint", async () => {
    const bodies: unknown[] = [];
    const fetchFn = async (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const body = JSON.parse(String(init?.body)) as { params: [string, { programId: string }, { encoding: string }] };
      bodies.push(body);
      const value = body.params[1].programId.startsWith("Tokenz") ? [solanaAccount(MINT, "1000000", "1"), solanaAccount(MINT, "500000", "0.5")] : [solanaAccount("OtherMint", "7", "7")];
      return new Response(JSON.stringify({ jsonrpc: "2.0", result: { value } }), { status: 200 });
    };
    const read = await createSolanaReader(SOL, index, fetchFn)("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", []);
    assert.equal(bodies.length, 2);
    assert.deepEqual(read.holdings, [{ chainKey: "solana", contract: MINT, cryptoIds: [40131], amount: 1.5, rawAmount: 1.5 }]);
  });

  it("fails the chain on an HTTP error", async () => {
    const fetchFn = async (): Promise<Response> => new Response("too many", { status: 429 });
    await assert.rejects(createSolanaReader(SOL, index, fetchFn)("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", []), /HTTP 429/);
  });
});
