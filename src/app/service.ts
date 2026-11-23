import { createCached, type CachedValue } from "./cached.ts";
import { toAssetView, toWalletView, type AssetView, type WalletView } from "./views.ts";
import type { CmcClient } from "../cmc/client.ts";
import { assessAsset } from "../engine/assess.ts";
import { hasPrice } from "../engine/consensus.ts";
import type { Asset, AssetReport, PriceHistory } from "../engine/types.ts";
import { judgePositions } from "../positions.ts";
import { buildAddressIndex, type AddressIndex } from "../wallet/address-index.ts";
import { detectOwnerKind } from "../wallet/addresses.ts";
import { readWallet } from "../wallet/read.ts";
import type { Chain, ChainReader } from "../wallet/types.ts";

const MAX_QUERY_LENGTH = 64;
const SYMBOL = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,19}$/;
export const HISTORY_DAYS = 30;

export type Query = { readonly kind: "wallet"; readonly owner: string } | { readonly kind: "symbol"; readonly symbol: string };

interface Meta {
  readonly asOf: string;
  readonly stale: boolean;
  readonly query: string;
  readonly historyDays: number | null;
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
  readonly historyTtlMs: number;
}

interface IndexState {
  readonly index: AddressIndex;
  readonly rejectedIds: number;
  readonly builtFrom: ReadonlySet<number>;
}

interface Reports {
  readonly reports: readonly AssetReport[];
  readonly quotes: CachedValue<readonly Asset[]>;
  readonly history: CachedValue<PriceHistory> | null;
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

function wrapperIds(assets: readonly Asset[]): readonly number[] {
  return [...new Set(assets.flatMap((a) => a.wrappers.map((w) => w.cryptoId)))];
}

function comparableIds(assets: readonly Asset[]): readonly number[] {
  return [
    ...new Set(
      assets.flatMap((a) => {
        const priced = a.wrappers.filter(hasPrice);
        return priced.length >= 2 ? priced.map((w) => w.cryptoId) : [];
      }),
    ),
  ];
}

function logHistoryFailure(error: unknown): null {
  process.stderr.write(`price history unavailable, answering without it: ${error instanceof Error ? error.message : String(error)}\n`);
  return null;
}

export function createService(deps: ServiceDeps): Service {
  const { cmc, chains, now } = deps;
  const quotes = createCached(async () => {
    const assets = await cmc.fetchQuotes(await cmc.fetchTokenizedIds());
    if (assets.length === 0) throw new Error("CMC returned no assets with tokens");
    return assets;
  }, { ttlMs: deps.quoteTtlMs, now });
  const history = createCached(async () => cmc.fetchHistory(comparableIds((await quotes.get()).value), HISTORY_DAYS), { ttlMs: deps.historyTtlMs, now });
  const index = createCached<IndexState>(async () => {
    const ids = wrapperIds((await quotes.get()).value);
    const info = await cmc.fetchInfo(ids);
    return { index: buildAddressIndex(info.entries, chains), rejectedIds: info.rejectedIds.length, builtFrom: new Set(ids) };
  }, { ttlMs: deps.indexTtlMs, now });

  let memo: { readonly key: string; readonly reports: readonly AssetReport[] } | null = null;

  async function currentReports(): Promise<Reports> {
    const q = await quotes.get();
    const h = await history.get().catch(logHistoryFailure);
    const key = `${q.fetchedAt}:${h?.fetchedAt ?? "none"}`;
    const reports = memo?.key === key ? memo.reports : q.value.map((a) => assessAsset(a, h?.value));
    memo = { key, reports };
    return { reports, quotes: q, history: h };
  }

  return {
    warm: async () => {
      await quotes.get();
      await Promise.all([index.get(), history.get().catch(logHistoryFailure)]);
    },
    check: async (query) => {
      const { reports, quotes: q, history: h } = await currentReports();
      const historyStale = h?.stale ?? false;
      const meta = {
        asOf: new Date(q.fetchedAt).toISOString(),
        query: query.kind === "wallet" ? query.owner : query.symbol,
        historyDays: h === null ? null : HISTORY_DAYS,
      };
      if (query.kind === "symbol") {
        return { ...meta, kind: "symbol", stale: q.stale || historyStale, assets: reports.filter((r) => matchesSymbol(r, query.symbol)).map(toAssetView) };
      }
      const known = (await index.get()).value.builtFrom;
      if (wrapperIds(q.value).some((id) => !known.has(id))) index.invalidate();
      const ix = await index.get();
      const wallet = await readWallet(query.owner, ix.value.index, chains, deps.readerFor(ix.value.index));
      const positions = judgePositions(wallet.holdings, reports);
      return { ...meta, kind: "wallet", stale: q.stale || ix.stale || historyStale, wallet: toWalletView(wallet, positions, ix.value.index, ix.value.rejectedIds) };
    },
  };
}
