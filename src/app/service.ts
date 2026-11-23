import { createCached } from "./cached.ts";
import { toAssetView, toWalletView, type AssetView, type WalletView } from "./views.ts";
import type { CmcClient } from "../cmc/client.ts";
import { assessAsset } from "../engine/assess.ts";
import type { AssetReport } from "../engine/types.ts";
import { judgePositions } from "../positions.ts";
import { buildAddressIndex, type AddressIndex } from "../wallet/address-index.ts";
import { detectOwnerKind } from "../wallet/addresses.ts";
import { readWallet } from "../wallet/read.ts";
import type { Chain, ChainReader } from "../wallet/types.ts";

const MAX_QUERY_LENGTH = 64;
const SYMBOL = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,19}$/;

export type Query = { readonly kind: "wallet"; readonly owner: string } | { readonly kind: "symbol"; readonly symbol: string };

interface Meta {
  readonly asOf: string;
  readonly stale: boolean;
  readonly query: string;
}

export type CheckResult = (Meta & { readonly kind: "symbol"; readonly assets: readonly AssetView[] }) | (Meta & { readonly kind: "wallet"; readonly wallet: WalletView });

export interface Service {
  readonly check: (query: Query) => Promise<CheckResult>;
  readonly warm: () => Promise<void>;
}

export interface ServiceDeps {
  readonly cmc: CmcClient;
  readonly chains: readonly Chain[];
  readonly readerFor: (index: AddressIndex) => (chain: Chain) => ChainReader;
  readonly now: () => number;
  readonly quoteTtlMs: number;
  readonly indexTtlMs: number;
}

interface IndexState {
  readonly index: AddressIndex;
  readonly rejectedIds: number;
  readonly builtFrom: ReadonlySet<number>;
}

function wrapperIds(reports: readonly AssetReport[]): readonly number[] {
  return [...new Set(reports.flatMap((r) => r.wrappers.map((w) => w.wrapper.cryptoId)))];
}

export function parseQuery(raw: string): Query | null {
  const q = raw.trim();
  if (q.length === 0 || q.length > MAX_QUERY_LENGTH) return null;
  if (detectOwnerKind(q) !== null) return { kind: "wallet", owner: q };
  if (q.startsWith("0x") || !SYMBOL.test(q)) return null;
  return { kind: "symbol", symbol: q.toUpperCase() };
}

function matchesSymbol(report: AssetReport, symbol: string): boolean {
  return report.asset.symbol.toUpperCase() === symbol || report.wrappers.some((w) => w.wrapper.symbol?.toUpperCase() === symbol);
}

export function createService(deps: ServiceDeps): Service {
  const { cmc, chains, now } = deps;
  const quotes = createCached(async () => {
    const assets = await cmc.fetchQuotes(await cmc.fetchTokenizedIds());
    if (assets.length === 0) throw new Error("CMC returned no assets with tokens");
    return assets.map(assessAsset);
  }, { ttlMs: deps.quoteTtlMs, now });
  const index = createCached<IndexState>(async () => {
    const ids = wrapperIds((await quotes.get()).value);
    const info = await cmc.fetchInfo(ids);
    return { index: buildAddressIndex(info.entries, chains), rejectedIds: info.rejectedIds.length, builtFrom: new Set(ids) };
  }, { ttlMs: deps.indexTtlMs, now });

  return {
    warm: async () => {
      await quotes.get();
      await index.get();
    },
    check: async (query) => {
      const q = await quotes.get();
      const meta = { asOf: new Date(q.fetchedAt).toISOString(), query: query.kind === "wallet" ? query.owner : query.symbol };
      if (query.kind === "symbol") {
        return { ...meta, kind: "symbol", stale: q.stale, assets: q.value.filter((r) => matchesSymbol(r, query.symbol)).map(toAssetView) };
      }
      const known = (await index.get()).value.builtFrom;
      if (wrapperIds(q.value).some((id) => !known.has(id))) index.invalidate();
      const ix = await index.get();
      const wallet = await readWallet(query.owner, ix.value.index, chains, deps.readerFor(ix.value.index));
      const positions = judgePositions(wallet.holdings, q.value);
      return { ...meta, kind: "wallet", stale: q.stale || ix.stale, wallet: toWalletView(wallet, positions, ix.value.index, ix.value.rejectedIds) };
    },
  };
}
