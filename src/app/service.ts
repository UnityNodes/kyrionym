import { createCached, type CachedOptions, type CachedValue } from "./cached.ts";
import { historyCodec, quotesCodec } from "./codecs.ts";
import type { SnapshotCodec, SnapshotStore } from "./snapshot.ts";
import { toAssetView, toIssuerDetail, toIssuerSummary, toWalletView, type AssetView, type IssuerDetail, type IssuerSummary, type WalletView } from "./views.ts";
import type { CmcClient } from "../cmc/client.ts";
import type { IssuerPage, Underlying } from "../cmc/meta.ts";
import { assessAsset } from "../engine/assess.ts";
import { hasPrice } from "../engine/consensus.ts";
import type { Asset, AssetReport, DailyClose, PriceHistory, Verdict } from "../engine/types.ts";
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

export interface IssuerScorecard {
  readonly asOf: string;
  readonly issuers: readonly IssuerSummary[];
}

export interface Summary {
  readonly asOf: string;
  readonly assets: number;
  readonly wrappers: number;
  readonly withHistory: number;
  readonly historyDays: number | null;
  readonly evmChains: number;
  readonly solana: boolean;
  readonly verdicts: Partial<Record<Verdict, number>>;
}

export interface SeriesResult {
  readonly asOf: string;
  readonly historyDays: number;
  readonly series: Readonly<Record<string, readonly DailyClose[]>>;
}

export interface Service {
  readonly check: (query: Query) => Promise<CheckResult>;
  readonly summary: () => Promise<Summary>;
  readonly series: (cryptoIds: readonly number[]) => Promise<SeriesResult>;
  readonly issuers: () => Promise<IssuerScorecard>;
  readonly issuer: (issuerId: string) => Promise<IssuerDetail | null>;
  readonly warm: () => Promise<void>;
}

const META_TTL_MS = 24 * 60 * 60 * 1000;
const META_MAX_STALE_MS = 7 * META_TTL_MS;
const HISTORY_STALE_FACTOR = 8;
const INFO_RETRY_MS = 60_000;
const SNAPSHOT_MAX_STALE_MS = 30 * META_TTL_MS;

export interface ServiceDeps {
  readonly cmc: CmcClient;
  readonly chains: readonly Chain[];
  readonly readerFor: (index: AddressIndex) => (chain: Chain) => ChainReader;
  readonly now: () => number;
  readonly quoteTtlMs: number;
  readonly indexTtlMs: number;
  readonly historyTtlMs: number;
  readonly snapshots?: SnapshotStore;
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

function logFailure(what: string): (error: unknown) => null {
  return (error) => {
    process.stderr.write(`${what} unavailable, answering without it: ${error instanceof Error ? error.message : String(error)}\n`);
    return null;
  };
}

const logHistoryFailure = logFailure("price history");

function persisted<T>(store: SnapshotStore | undefined, name: string, codec: SnapshotCodec<T>): Partial<CachedOptions<T>> {
  if (store === undefined) return {};
  return {
    initial: store.read(name, codec),
    maxStaleMs: SNAPSHOT_MAX_STALE_MS,
    onFresh: (good) => {
      store.write(name, codec, good).catch((error: unknown) => process.stderr.write(`snapshot ${name} not saved: ${error instanceof Error ? error.message : String(error)}\n`));
    },
  };
}

export function createService(deps: ServiceDeps): Service {
  const { cmc, chains, now } = deps;
  const quotes = createCached(async () => {
    const assets = await cmc.fetchQuotes(await cmc.fetchTokenizedIds());
    if (assets.length === 0) throw new Error("CMC returned no assets with tokens");
    return assets;
  }, { ttlMs: deps.quoteTtlMs, now, ...persisted(deps.snapshots, "quotes", quotesCodec) });
  const history = createCached(async () => cmc.fetchHistory(comparableIds((await quotes.get()).value), HISTORY_DAYS), {
    ttlMs: deps.historyTtlMs,
    now,
    maxStaleMs: deps.historyTtlMs * HISTORY_STALE_FACTOR,
    ...persisted(deps.snapshots, "history", historyCodec),
  });
  const index = createCached<IndexState>(async () => {
    const ids = wrapperIds((await quotes.get()).value);
    const info = await cmc.fetchInfo(ids);
    return { index: buildAddressIndex(info.entries, chains), rejectedIds: info.rejectedIds.length, builtFrom: new Set(ids) };
  }, { ttlMs: deps.indexTtlMs, now });

  const metaOptions = { ttlMs: META_TTL_MS, now, maxStaleMs: META_MAX_STALE_MS };
  const issuerList = createCached(async () => cmc.fetchIssuers(), metaOptions);
  const issuerPages = new Map<string, ReturnType<typeof createCached<IssuerPage>>>();
  const underlyings = new Map<number, { readonly value: Underlying | null; readonly at: number }>();
  let infoFailedAt = Number.NEGATIVE_INFINITY;

  async function underlyingFor(rwaIds: readonly number[]): Promise<ReadonlyMap<number, Underlying>> {
    const missing = rwaIds.filter((id) => {
      const hit = underlyings.get(id);
      return hit === undefined || now() - hit.at >= META_TTL_MS;
    });
    if (missing.length > 0 && now() - infoFailedAt >= INFO_RETRY_MS) {
      const fetched = await cmc.fetchRwaInfo(missing).catch((error: unknown) => {
        infoFailedAt = now();
        return logFailure("RWA info")(error);
      });
      if (fetched) for (const id of missing) underlyings.set(id, { value: fetched.get(id) ?? null, at: now() });
    }
    return new Map(rwaIds.flatMap((id) => {
      const value = underlyings.get(id)?.value;
      return value ? [[id, value] as const] : [];
    }));
  }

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
    summary: async () => {
      const { reports, quotes: q, history: h } = await currentReports();
      const all = reports.flatMap((r) => r.wrappers);
      const verdicts = all.reduce<Partial<Record<Verdict, number>>>((acc, w) => ({ ...acc, [w.verdict]: (acc[w.verdict] ?? 0) + 1 }), {});
      return {
        asOf: new Date(q.fetchedAt).toISOString(),
        assets: reports.length,
        wrappers: all.length,
        withHistory: h?.value.size ?? 0,
        historyDays: h === null ? null : HISTORY_DAYS,
        evmChains: chains.filter((c) => c.kind === "evm").length,
        solana: chains.some((c) => c.kind === "solana"),
        verdicts,
      };
    },
    series: async (cryptoIds) => {
      const h = await history.get();
      const series = Object.fromEntries(cryptoIds.flatMap((id) => {
        const closes = h.value.get(id);
        return closes ? [[String(id), closes] as const] : [];
      }));
      return { asOf: new Date(h.fetchedAt).toISOString(), historyDays: HISTORY_DAYS, series };
    },
    issuers: async () => {
      const [{ reports, quotes: q }, list] = await Promise.all([currentReports(), issuerList.get()]);
      const issuers = list.value
        .map((i) => toIssuerSummary(i, reports))
        .sort((a, b) => b.flagged - a.flagged || (b.verdicts.DIFFERENT_UNIT ?? 0) - (a.verdicts.DIFFERENT_UNIT ?? 0) || b.wrappersPriced - a.wrappersPriced);
      return { asOf: new Date(q.fetchedAt).toISOString(), issuers };
    },
    issuer: async (issuerId) => {
      const known = (await issuerList.get()).value.find((i) => i.issuerId === issuerId);
      if (!known) return null;
      const cached = issuerPages.get(issuerId) ?? createCached(async () => cmc.fetchIssuer(issuerId), metaOptions);
      issuerPages.set(issuerId, cached);
      const [{ reports }, page] = await Promise.all([currentReports(), cached.get()]);
      return toIssuerDetail(known, page.value, reports);
    },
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
        const matched = reports.filter((r) => matchesSymbol(r, query.symbol));
        const facts = await underlyingFor(matched.map((r) => r.asset.rwaId));
        return { ...meta, kind: "symbol", stale: q.stale || historyStale, assets: matched.map((r) => toAssetView(r, facts.get(r.asset.rwaId) ?? null)) };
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
