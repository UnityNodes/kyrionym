import { formatUnits } from "viem";
import { lookup, type AddressIndex } from "./address-index.ts";
import type { Chain, ChainReader } from "./types.ts";

const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"] as const;
const RPC_TIMEOUT_MS = 20_000;

type Json = Record<string, unknown>;

export interface SolanaTokenAccount {
  readonly mint: string;
  readonly amount: number;
  readonly rawAmount: number;
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function path(value: unknown, keys: readonly string[]): unknown {
  return keys.reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), value);
}

export function parseSolanaTokenAccounts(body: unknown): readonly SolanaTokenAccount[] {
  if (!isRecord(body)) throw new Error("Solana RPC response is not an object");
  if (isRecord(body.error)) throw new Error(`Solana RPC error ${String(body.error.code)}: ${String(body.error.message)}`);
  const accounts = path(body, ["result", "value"]);
  if (!Array.isArray(accounts)) throw new Error("Solana RPC response has no result.value");
  return accounts.flatMap((account, i) => {
    const info = path(account, ["account", "data", "parsed", "info"]);
    const mint = path(info, ["mint"]);
    const raw = path(info, ["tokenAmount", "amount"]);
    const ui = path(info, ["tokenAmount", "uiAmountString"]);
    const decimals = path(info, ["tokenAmount", "decimals"]);
    if (typeof mint !== "string" || typeof raw !== "string" || typeof ui !== "string" || typeof decimals !== "number") throw new Error(`Solana token account ${i} has an unexpected shape`);
    return raw === "0" ? [] : [{ mint, amount: Number(ui), rawAmount: Number(formatUnits(BigInt(raw), decimals)) }];
  });
}

export function createSolanaReader(chain: Chain, index: AddressIndex, fetchFn: typeof fetch): ChainReader {
  async function accountsFor(owner: string, programId: string): Promise<readonly SolanaTokenAccount[]> {
    const res = await fetchFn(chain.rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [owner, { programId }, { encoding: "jsonParsed" }] }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    return parseSolanaTokenAccounts(await res.json());
  }

  return async (owner) => {
    const accounts = (await Promise.all(TOKEN_PROGRAMS.map((p) => accountsFor(owner, p)))).flat();
    const totals = accounts.reduce<ReadonlyMap<string, { readonly amount: number; readonly rawAmount: number }>>((acc, a) => {
      const prev = acc.get(a.mint) ?? { amount: 0, rawAmount: 0 };
      return new Map([...acc, [a.mint, { amount: prev.amount + a.amount, rawAmount: prev.rawAmount + a.rawAmount }]]);
    }, new Map());
    const holdings = [...totals].flatMap(([mint, t]) => {
      const cryptoIds = lookup(index, chain.key, mint);
      return cryptoIds.length === 0 ? [] : [{ chainKey: chain.key, contract: mint, cryptoIds, amount: t.amount, rawAmount: t.rawAmount }];
    });
    return { holdings, failedContracts: [] };
  };
}
