import { formatRatio, formatUsd } from "./format.ts";
import type { ComparedVerdict, Consensus, RatioHistory, UnitMatch } from "./types.ts";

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

function range(h: RatioHistory): string {
  return `${formatRatio(h.min)} to ${formatRatio(h.max)}`;
}

function peerName(h: RatioHistory): string {
  return h.peerSymbol ?? `#${h.peerCryptoId}`;
}

function held(h: RatioHistory | null): string {
  return h ? `; against ${peerName(h)} it sat at its usual ${formatRatio(h.median)} on ${h.days - h.offDays} of ${h.days} days (range ${range(h)})` : "";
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

export function differentUnitEvidence(price: number, ratio: number, consensus: Consensus, unit: UnitMatch, h: RatioHistory | null): string {
  return `${against(price, consensus)}: ${formatRatio(ratio)}, matches ${unit.label}${held(h)}`;
}

export function comparedEvidence(verdict: ComparedVerdict, price: number, ratio: number, consensus: Consensus, volume24h: number | null, h: RatioHistory | null): string {
  const base = against(price, consensus);
  const shift = formatRatio(ratio);
  switch (verdict) {
    case "SAME_UNIT":
      return `${base}, ${shift}`;
    case "THIN":
      return `${base}, ${shift}, ${quietness(volume24h)}`;
    case "STALE":
      return `${base}: ${shift} with ${quietness(volume24h)}${held(h)}`;
    case "DIVERGENT":
      return `${base}: ${shift} with ${formatUsd(volume24h ?? 0)} traded in 24h and no unit that explains it${held(h)}`;
    case "UNRELIABLE_PRICE":
      return h
        ? `${base}, ${shift} today; even against the steadiest other wrapper, ${peerName(h)}, the CoinMarketCap price was more than 25% off its usual ${formatRatio(h.median)} on ${h.offDays} of ${h.days} days (range ${range(h)}), so neither the value nor a unit can be read from it`
        : `${base}, ${shift}`;
  }
}
