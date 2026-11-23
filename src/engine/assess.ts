import { findConsensus, hasPrice, withinTolerance } from "./consensus.ts";
import { comparedEvidence, differentUnitEvidence, noConsensusEvidence, noPeersEvidence, noPriceEvidence } from "./evidence.ts";
import { isUnreliable, ratioHistory, UNRELIABLE_OFF_DAYS } from "./history.ts";
import { matchNamedUnit, matchShareRatio } from "./units.ts";
import type {
  Asset,
  AssetReport,
  CmcAverageCheck,
  ComparedVerdict,
  Consensus,
  PriceHistory,
  RatioHistory,
  UnitMatch,
  Wrapper,
  WrapperVerdict,
} from "./types.ts";

type Classification = { readonly verdict: "DIFFERENT_UNIT"; readonly unit: UnitMatch } | { readonly verdict: ComparedVerdict; readonly unit: null };

const NO_HISTORY: PriceHistory = new Map();

function traded(wrapper: Wrapper): boolean {
  return wrapper.volume24h !== null && wrapper.volume24h > 0;
}

function classifySteady(wrapper: Wrapper, ratio: number, h: RatioHistory): Classification {
  const offToday = !withinTolerance(ratio / h.median);
  const unit = offToday ? null : (matchNamedUnit(h.median) ?? matchShareRatio(h.median));
  if (unit) return { verdict: "DIFFERENT_UNIT", unit };
  return { verdict: traded(wrapper) ? "DIVERGENT" : "STALE", unit: null };
}

function classifyToday(wrapper: Wrapper, ratio: number): Classification {
  const named = matchNamedUnit(ratio);
  if (named) return { verdict: "DIFFERENT_UNIT", unit: named };
  if (!traded(wrapper)) return { verdict: "STALE", unit: null };
  const share = matchShareRatio(ratio);
  if (share) return { verdict: "DIFFERENT_UNIT", unit: share };
  return { verdict: "DIVERGENT", unit: null };
}

function classify(wrapper: Wrapper, ratio: number, h: RatioHistory | null): Classification {
  if (withinTolerance(ratio)) return { verdict: traded(wrapper) ? "SAME_UNIT" : "THIN", unit: null };
  if (h && isUnreliable(h)) return { verdict: "UNRELIABLE_PRICE", unit: null };
  return h && h.offDays < UNRELIABLE_OFF_DAYS ? classifySteady(wrapper, ratio, h) : classifyToday(wrapper, ratio);
}

function assessWrapper(asset: Asset, wrapper: Wrapper, consensus: Consensus | null, priced: number, peers: readonly Wrapper[], history: PriceHistory): WrapperVerdict {
  if (!hasPrice(wrapper)) {
    return { wrapper, verdict: "NO_PRICE", ratio: null, unit: null, history: null, evidence: noPriceEvidence(wrapper.price) };
  }
  if (priced < 2) {
    return { wrapper, verdict: "NO_PEERS", ratio: null, unit: null, history: null, evidence: noPeersEvidence(wrapper.price, asset.symbol) };
  }
  if (consensus === null) {
    return { wrapper, verdict: "NO_CONSENSUS", ratio: null, unit: null, history: null, evidence: noConsensusEvidence(wrapper.price, priced) };
  }
  const ratio = wrapper.price / consensus.price;
  const h = ratioHistory(wrapper, peers, history);
  const found = classify(wrapper, ratio, h);
  if (found.verdict === "DIFFERENT_UNIT") {
    return { wrapper, verdict: found.verdict, ratio, unit: found.unit, history: h, evidence: differentUnitEvidence(wrapper.price, ratio, consensus, found.unit, h) };
  }
  return { wrapper, verdict: found.verdict, ratio, unit: null, history: h, evidence: comparedEvidence(found.verdict, wrapper.price, ratio, consensus, wrapper.volume24h, h) };
}

function checkCmcAverage(value: number | null, consensus: Consensus | null): CmcAverageCheck {
  if (value === null || !Number.isFinite(value) || value <= 0 || consensus === null) {
    return { value, ratio: null, misleading: false };
  }
  const ratio = value / consensus.price;
  return { value, ratio, misleading: !withinTolerance(ratio) };
}

export function assessAsset(asset: Asset, history: PriceHistory = NO_HISTORY): AssetReport {
  const priced = asset.wrappers.filter(hasPrice);
  const consensus = findConsensus(priced);
  const peers = consensus ? priced.filter((w) => withinTolerance(w.price / consensus.price)) : [];
  return {
    asset,
    consensus,
    cmcAverage: checkCmcAverage(asset.cmcAverage, consensus),
    wrappers: asset.wrappers.map((w) => assessWrapper(asset, w, consensus, priced.length, peers, history)),
  };
}
