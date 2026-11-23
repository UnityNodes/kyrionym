import type { Asset, AssetReport, WrapperVerdict } from "./engine/types.ts";
import type { Holding } from "./wallet/types.ts";

export interface Position {
  readonly holding: Holding;
  readonly asset: Asset;
  readonly verdict: WrapperVerdict;
  readonly consensusPrice: number | null;
  readonly valueUsd: number | null;
  readonly inConsensusUnits: number | null;
  readonly ambiguousContract: boolean;
  readonly balanceScale: number | null;
}

const SCALE_TOLERANCE = 0.05;

function scaleOf(holding: Holding): number | null {
  if (holding.rawAmount === undefined || holding.rawAmount <= 0) return null;
  const scale = holding.amount / holding.rawAmount;
  return Math.abs(scale - 1) > 0.005 ? scale : null;
}

function pricedAmount(holding: Holding, verdict: WrapperVerdict, scale: number | null): number {
  if (scale === null || holding.rawAmount === undefined || verdict.verdict !== "DIFFERENT_UNIT") return holding.amount;
  return Math.abs(scale / verdict.unit.factor - 1) <= SCALE_TOLERANCE ? holding.rawAmount : holding.amount;
}

export interface PositionsResult {
  readonly positions: readonly Position[];
  readonly unmatched: readonly Holding[];
}

interface Located {
  readonly report: AssetReport;
  readonly verdict: WrapperVerdict;
}

function locate(reports: readonly AssetReport[]): ReadonlyMap<number, Located> {
  return new Map(reports.flatMap((report) => report.wrappers.map((verdict) => [verdict.wrapper.cryptoId, { report, verdict }] as const)));
}

function toPosition(holding: Holding, found: Located): Position {
  const { report, verdict } = found;
  const price = verdict.wrapper.price;
  const scale = scaleOf(holding);
  const units = pricedAmount(holding, verdict, scale);
  return {
    holding,
    asset: report.asset,
    verdict,
    consensusPrice: report.consensus?.price ?? null,
    valueUsd: price !== null && price > 0 ? units * price : null,
    inConsensusUnits: verdict.verdict === "DIFFERENT_UNIT" ? units * verdict.ratio : null,
    ambiguousContract: holding.cryptoIds.length > 1,
    balanceScale: scale,
  };
}

export function judgePositions(holdings: readonly Holding[], reports: readonly AssetReport[]): PositionsResult {
  const byCryptoId = locate(reports);
  const matched = holdings.map((h) => ({ holding: h, found: h.cryptoIds.flatMap((id) => byCryptoId.get(id) ?? []) }));
  return {
    positions: matched.flatMap(({ holding, found }) => found.map((f) => toPosition(holding, f))),
    unmatched: matched.filter((m) => m.found.length === 0).map((m) => m.holding),
  };
}
