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
  return {
    holding,
    asset: report.asset,
    verdict,
    consensusPrice: report.consensus?.price ?? null,
    valueUsd: price !== null && price > 0 ? holding.amount * price : null,
    inConsensusUnits: verdict.verdict === "DIFFERENT_UNIT" ? holding.amount * verdict.ratio : null,
    ambiguousContract: holding.cryptoIds.length > 1,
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
