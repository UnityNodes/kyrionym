import { formatRatio, formatUsd } from "./format.ts";
import type { ComparedVerdict, Consensus, UnitMatch } from "./types.ts";

function quietness(volume24h: number | null): string {
  return volume24h === null ? "no volume reported" : "no trades in the last 24h";
}

function against(price: number, consensus: Consensus): string {
  const support =
    consensus.basis === "only_traded"
      ? `the only traded wrapper of ${consensus.priced} priced`
      : `${consensus.agreeing} of ${consensus.priced} priced wrappers`;
  return `${formatUsd(price)} vs consensus ${formatUsd(consensus.price)} (${support})`;
}

export function noPriceEvidence(price: number | null): string {
  return price === null ? "CoinMarketCap returns no price for this wrapper" : `CoinMarketCap returns a price of ${formatUsd(price)}, which cannot be compared`;
}

export function noPeersEvidence(price: number, assetSymbol: string): string {
  return `${formatUsd(price)}, the only priced wrapper of ${assetSymbol}; nothing to compare with`;
}

export function noConsensusEvidence(price: number, priced: number): string {
  return `${formatUsd(price)}; the ${priced} priced wrappers split into price levels with equal support, so there is no reference price`;
}

export function differentUnitEvidence(price: number, ratio: number, consensus: Consensus, unit: UnitMatch): string {
  return `${against(price, consensus)}: ${formatRatio(ratio)}, matches ${unit.label}`;
}

export function comparedEvidence(verdict: ComparedVerdict, price: number, ratio: number, consensus: Consensus, volume24h: number | null): string {
  const base = against(price, consensus);
  const shift = formatRatio(ratio);
  switch (verdict) {
    case "SAME_UNIT":
      return `${base}, ${shift}`;
    case "THIN":
      return `${base}, ${shift}, ${quietness(volume24h)}`;
    case "STALE":
      return `${base}: ${shift} with ${quietness(volume24h)}`;
    case "DIVERGENT":
      return `${base}: ${shift} with ${formatUsd(volume24h ?? 0)} traded in 24h and no unit that explains it`;
  }
}
