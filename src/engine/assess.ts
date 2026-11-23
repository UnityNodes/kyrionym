import { findConsensus, hasPrice, withinTolerance } from "./consensus.ts";
import { comparedEvidence, differentUnitEvidence, noConsensusEvidence, noPeersEvidence, noPriceEvidence } from "./evidence.ts";
import { matchNamedUnit, matchShareRatio } from "./units.ts";
import type { Asset, AssetReport, CmcAverageCheck, ComparedVerdict, Consensus, UnitMatch, Wrapper, WrapperVerdict } from "./types.ts";

type Classification = { readonly verdict: "DIFFERENT_UNIT"; readonly unit: UnitMatch } | { readonly verdict: ComparedVerdict; readonly unit: null };

function traded(wrapper: Wrapper): boolean {
  return wrapper.volume24h !== null && wrapper.volume24h > 0;
}

function classifyOffConsensus(wrapper: Wrapper, ratio: number): Classification {
  const named = matchNamedUnit(ratio);
  if (named) return { verdict: "DIFFERENT_UNIT", unit: named };
  if (!traded(wrapper)) return { verdict: "STALE", unit: null };
  const share = matchShareRatio(ratio);
  if (share) return { verdict: "DIFFERENT_UNIT", unit: share };
  return { verdict: "DIVERGENT", unit: null };
}

function classify(wrapper: Wrapper, ratio: number): Classification {
  if (!withinTolerance(ratio)) return classifyOffConsensus(wrapper, ratio);
  return { verdict: traded(wrapper) ? "SAME_UNIT" : "THIN", unit: null };
}

function assessWrapper(asset: Asset, wrapper: Wrapper, consensus: Consensus | null, priced: number): WrapperVerdict {
  if (!hasPrice(wrapper)) {
    return { wrapper, verdict: "NO_PRICE", ratio: null, unit: null, evidence: noPriceEvidence(wrapper.price) };
  }
  if (priced < 2) {
    return { wrapper, verdict: "NO_PEERS", ratio: null, unit: null, evidence: noPeersEvidence(wrapper.price, asset.symbol) };
  }
  if (consensus === null) {
    return { wrapper, verdict: "NO_CONSENSUS", ratio: null, unit: null, evidence: noConsensusEvidence(wrapper.price, priced) };
  }
  const ratio = wrapper.price / consensus.price;
  const found = classify(wrapper, ratio);
  if (found.verdict === "DIFFERENT_UNIT") {
    return { wrapper, verdict: found.verdict, ratio, unit: found.unit, evidence: differentUnitEvidence(wrapper.price, ratio, consensus, found.unit) };
  }
  return { wrapper, verdict: found.verdict, ratio, unit: null, evidence: comparedEvidence(found.verdict, wrapper.price, ratio, consensus, wrapper.volume24h) };
}

function checkCmcAverage(value: number | null, consensus: Consensus | null): CmcAverageCheck {
  if (value === null || !Number.isFinite(value) || value <= 0 || consensus === null) {
    return { value, ratio: null, misleading: false };
  }
  const ratio = value / consensus.price;
  return { value, ratio, misleading: !withinTolerance(ratio) };
}

export function assessAsset(asset: Asset): AssetReport {
  const priced = asset.wrappers.filter(hasPrice);
  const consensus = findConsensus(priced);
  return {
    asset,
    consensus,
    cmcAverage: checkCmcAverage(asset.cmcAverage, consensus),
    wrappers: asset.wrappers.map((w) => assessWrapper(asset, w, consensus, priced.length)),
  };
}
