import type { Issuer, IssuerPage, Underlying } from "../cmc/meta.ts";
import type { AssetReport, CmcAverageCheck, Consensus, RatioHistory, UnitMatch, Verdict, WrapperVerdict } from "../engine/types.ts";
import type { Position, PositionsResult } from "../positions.ts";
import type { AddressIndex } from "../wallet/address-index.ts";
import type { ChainKind, UnreadChain, WalletRead } from "../wallet/types.ts";

export interface WrapperView {
  readonly cryptoId: number;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly issuer: string | null;
  readonly issuerId: string | null;
  readonly price: number | null;
  readonly marketCap: number | null;
  readonly volume24h: number | null;
  readonly verdict: Verdict;
  readonly ratio: number | null;
  readonly unit: UnitMatch | null;
  readonly history: RatioHistory | null;
  readonly evidence: string;
}

export interface AssetView {
  readonly rwaId: number;
  readonly symbol: string;
  readonly name: string;
  readonly assetType: string;
  readonly underlying: Underlying | null;
  readonly consensus: Consensus | null;
  readonly cmcAverage: CmcAverageCheck;
  readonly wrappers: readonly WrapperView[];
}

export interface PositionView {
  readonly chainKey: string;
  readonly contract: string;
  readonly amount: number;
  readonly cryptoId: number;
  readonly wrapperSymbol: string | null;
  readonly issuer: string | null;
  readonly assetSymbol: string;
  readonly assetName: string;
  readonly verdict: Verdict;
  readonly ratio: number | null;
  readonly unit: UnitMatch | null;
  readonly history: RatioHistory | null;
  readonly evidence: string;
  readonly price: number | null;
  readonly valueUsd: number | null;
  readonly consensusPrice: number | null;
  readonly inConsensusUnits: number | null;
  readonly ambiguousContract: boolean;
  readonly balanceScale: number | null;
}

export interface NotChecked {
  readonly otherChains: readonly { readonly platform: string; readonly count: number }[];
  readonly malformedAddresses: readonly { readonly chainKey: string; readonly count: number }[];
  readonly rejectedIds: number;
}

export interface WalletView {
  readonly owner: string;
  readonly kind: ChainKind;
  readonly complete: boolean;
  readonly chainsRead: readonly string[];
  readonly skipped: readonly string[];
  readonly unread: readonly UnreadChain[];
  readonly failedContracts: number;
  readonly positions: readonly PositionView[];
  readonly unmatched: readonly { readonly chainKey: string; readonly contract: string; readonly amount: number }[];
  readonly notChecked: NotChecked;
}

export function toWrapperView(w: WrapperVerdict): WrapperView {
  const { wrapper } = w;
  return {
    cryptoId: wrapper.cryptoId,
    symbol: wrapper.symbol,
    name: wrapper.name,
    issuer: wrapper.issuer,
    issuerId: wrapper.issuerId,
    price: wrapper.price,
    marketCap: wrapper.marketCap,
    volume24h: wrapper.volume24h,
    verdict: w.verdict,
    ratio: w.ratio,
    unit: w.unit,
    history: w.history,
    evidence: w.evidence,
  };
}

export function toAssetView(report: AssetReport, underlying: Underlying | null): AssetView {
  const { asset } = report;
  return {
    rwaId: asset.rwaId,
    symbol: asset.symbol,
    name: asset.name,
    assetType: asset.assetType,
    underlying,
    consensus: report.consensus,
    cmcAverage: report.cmcAverage,
    wrappers: report.wrappers.map(toWrapperView),
  };
}

function toPositionView(p: Position): PositionView {
  return {
    chainKey: p.holding.chainKey,
    contract: p.holding.contract,
    amount: p.holding.amount,
    cryptoId: p.verdict.wrapper.cryptoId,
    wrapperSymbol: p.verdict.wrapper.symbol,
    issuer: p.verdict.wrapper.issuer,
    assetSymbol: p.asset.symbol,
    assetName: p.asset.name,
    verdict: p.verdict.verdict,
    ratio: p.verdict.ratio,
    unit: p.verdict.unit,
    history: p.verdict.history,
    evidence: p.verdict.evidence,
    price: p.verdict.wrapper.price,
    valueUsd: p.valueUsd,
    consensusPrice: p.consensusPrice,
    inConsensusUnits: p.inConsensusUnits,
    ambiguousContract: p.ambiguousContract,
    balanceScale: p.balanceScale,
  };
}

export function toWalletView(wallet: WalletRead, result: PositionsResult, index: AddressIndex, rejectedIds: number): WalletView {
  return {
    owner: wallet.owner,
    kind: wallet.kind,
    complete: wallet.unread.length === 0 && wallet.chainsRead.length > 0,
    chainsRead: wallet.chainsRead,
    skipped: wallet.skipped,
    unread: wallet.unread,
    failedContracts: wallet.failedContracts.length,
    positions: result.positions.map(toPositionView),
    unmatched: result.unmatched.map((h) => ({ chainKey: h.chainKey, contract: h.contract, amount: h.amount })),
    notChecked: {
      otherChains: [...index.unsupported].map(([platform, count]) => ({ platform, count })).sort((a, b) => b.count - a.count),
      malformedAddresses: [...index.invalid].map(([chainKey, count]) => ({ chainKey, count })),
      rejectedIds,
    },
  };
}

export interface IssuerSummary {
  readonly issuerId: string;
  readonly name: string;
  readonly website: string | null;
  readonly numTokens: number;
  readonly wrappersPriced: number;
  readonly flagged: number;
  readonly verdicts: Partial<Record<Verdict, number>>;
}

export interface IssuerTokenView {
  readonly cryptoId: number;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly assetSymbol: string | null;
  readonly verdict: Verdict | null;
  readonly evidence: string | null;
}

export interface IssuerDetail extends IssuerSummary {
  readonly tokens: readonly IssuerTokenView[];
}

const FLAGGED: readonly Verdict[] = ["DIFFERENT_UNIT", "UNRELIABLE_PRICE", "DIVERGENT", "STALE"];

function verdictsOf(issuerId: string, reports: readonly AssetReport[]): readonly WrapperVerdict[] {
  return reports.flatMap((r) => r.wrappers.filter((w) => w.wrapper.issuerId === issuerId));
}

export function toIssuerSummary(issuer: Issuer, reports: readonly AssetReport[]): IssuerSummary {
  const own = verdictsOf(issuer.issuerId, reports);
  const verdicts = own.reduce<Partial<Record<Verdict, number>>>((acc, w) => ({ ...acc, [w.verdict]: (acc[w.verdict] ?? 0) + 1 }), {});
  return {
    issuerId: issuer.issuerId,
    name: issuer.name,
    website: issuer.website,
    numTokens: issuer.numTokens,
    wrappersPriced: own.filter((w) => w.wrapper.price !== null && w.wrapper.price > 0).length,
    flagged: own.filter((w) => FLAGGED.includes(w.verdict)).length,
    verdicts,
  };
}

export function toIssuerDetail(issuer: Issuer, page: IssuerPage, reports: readonly AssetReport[]): IssuerDetail {
  const byId = new Map(reports.flatMap((r) => r.wrappers.map((w) => [w.wrapper.cryptoId, { report: r, w }] as const)));
  return {
    ...toIssuerSummary(issuer, reports),
    website: page.website ?? issuer.website,
    tokens: page.tokens.map((t) => {
      const found = byId.get(t.cryptoId);
      return { cryptoId: t.cryptoId, symbol: t.symbol, name: t.name, assetSymbol: found?.report.asset.symbol ?? null, verdict: found?.w.verdict ?? null, evidence: found?.w.evidence ?? null };
    }),
  };
}
