import { formatRatio, formatUsd } from "./format.ts";
import { isUnreliable } from "./history.ts";
import type { ComparedVerdict, Consensus, RatioHistory, UnitMatch } from "./types.ts";

const NAMED_PHRASES: Readonly<Record<string, readonly [string, string]>> = {
  "31.1035": ["1 token is 1 troy ounce where the others are 1 gram", "1 token is 1 gram where the others are 1 troy ounce"],
  "32.1507": ["1 token is 1 kilogram where the others are 1 troy ounce", "1 token is 1 troy ounce where the others are 1 kilogram"],
  "28.3495": ["1 token is 1 avoirdupois ounce where the others are 1 gram", "1 token is 1 gram where the others are 1 avoirdupois ounce"],
};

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
  const symbol = h.peerSymbol ?? `#${h.peerCryptoId}`;
  return h.peerIssuer ? `${symbol} (${h.peerIssuer})` : symbol;
}

function held(h: RatioHistory | null): string {
  return h ? `; against ${peerName(h)} it sat at its usual ${formatRatio(h.median)} on ${h.days - h.offDays} of ${h.days} days (range ${range(h)})` : "";
}

function unsteady(h: RatioHistory | null): string {
  return h && isUnreliable(h) ? `, though against ${peerName(h)} its CoinMarketCap price was more than 25% off its usual level on ${h.offDays} of ${h.days} days` : "";
}

function unitPhrase(unit: UnitMatch, ratio: number): string {
  const above = ratio >= 1;
  if (unit.kind === "share_ratio") {
    return above ? `${unit.label}, consistent with 1 token to ${unit.factor} of the others` : `${unit.label}, consistent with ${unit.factor} tokens to 1 of the others`;
  }
  const named = NAMED_PHRASES[String(unit.factor)];
  if (named) return `matches ${unit.label}: ${above ? named[0] : named[1]}`;
  return above ? `matches ${unit.label}: 1 token counts as ${unit.factor} of the others` : `matches ${unit.label}: ${unit.factor} tokens count as 1 of the others`;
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
  const value = h ? ". CoinMarketCap prices it per token, so balance times price still gives the value of a holding" : "";
  return `${against(price, consensus)}: ${formatRatio(ratio)}, ${unitPhrase(unit, ratio)}${held(h)}${value}`;
}

function unreliable(base: string, shift: string, h: RatioHistory | null): string {
  if (!h) return `${base}, ${shift}`;
  if (h.weekend) {
    return `${base}, ${shift} today; against ${peerName(h)} it reads ${formatRatio(h.weekend.weekend)} on weekends and ${formatRatio(h.weekend.weekday)} on weekdays, so CoinMarketCap mixes two prices for this token and neither the value nor a unit can be read from it`;
  }
  return `${base}, ${shift} today; even against the steadiest other wrapper, ${peerName(h)}, the CoinMarketCap price was more than 25% off its usual ${formatRatio(h.median)} on ${h.offDays} of ${h.days} days (range ${range(h)}), so neither the value nor a unit can be read from it`;
}

export function comparedEvidence(verdict: ComparedVerdict, price: number, ratio: number, consensus: Consensus, volume24h: number | null, h: RatioHistory | null): string {
  const base = against(price, consensus);
  const shift = formatRatio(ratio);
  switch (verdict) {
    case "SAME_UNIT":
      return `${base}, ${shift}${unsteady(h)}`;
    case "THIN":
      return `${base}, ${shift}, ${quietness(volume24h)}${unsteady(h)}`;
    case "STALE":
      return `${base}: ${shift} with ${quietness(volume24h)}${held(h)}`;
    case "DIVERGENT":
      return `${base}: ${shift} with ${formatUsd(volume24h ?? 0)} traded in 24h and no unit that explains it${held(h)}`;
    case "UNRELIABLE_PRICE":
      return unreliable(base, shift, h);
  }
}
