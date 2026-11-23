import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assessAsset } from "../src/engine/assess.ts";
import type { Asset, AssetReport, Wrapper, WrapperVerdict } from "../src/engine/types.ts";

function wrapper(symbol: string, price: number | null, volume24h: number | null = 1000, marketCap: number | null = 1000): Wrapper {
  return { cryptoId: symbol.length * 1000 + (price ?? 0), symbol, name: `${symbol} token`, issuer: `${symbol} issuer`, issuerId: null, price, marketCap, volume24h };
}

function asset(wrappers: readonly Wrapper[], cmcAverage: number | null = null): Asset {
  return { rwaId: 1, symbol: "TEST", name: "Test asset", assetType: "stock", cmcAverage, wrappers };
}

function verdictOf(report: AssetReport, symbol: string): WrapperVerdict {
  const found = report.wrappers.find((w) => w.wrapper.symbol === symbol);
  assert.ok(found, `no verdict for ${symbol}`);
  return found;
}

describe("assessAsset: same unit", () => {
  it("marks wrappers within 25% of the consensus as the same unit", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 101), wrapper("C", 99)]));
    assert.deepEqual(report.wrappers.map((w) => w.verdict), ["SAME_UNIT", "SAME_UNIT", "SAME_UNIT"]);
    assert.equal(report.consensus?.price, 100);
    assert.equal(report.consensus?.agreeing, 3);
    assert.equal(report.consensus?.basis, "agreement");
  });

  it("keeps a wrapper exactly 25% above the consensus in the same unit", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 100), wrapper("EDGE", 125)]));
    assert.equal(verdictOf(report, "EDGE").verdict, "SAME_UNIT");
  });

  it("moves a wrapper just past 25% out of the consensus", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 100), wrapper("PAST", 125.5)]));
    assert.equal(verdictOf(report, "PAST").verdict, "DIVERGENT");
  });

  it("treats a price 25% below the consensus as off, the same as 25% above", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 100.2), wrapper("LOW", 78, 500)]));
    assert.equal(verdictOf(report, "LOW").verdict, "DIVERGENT");
  });

  it("calls a wrapper in the consensus with no trades thin", () => {
    const report = assessAsset(asset([wrapper("A", 632.5), wrapper("B", 632.6), wrapper("QUIET", 632.49, 0)]));
    assert.equal(verdictOf(report, "QUIET").verdict, "THIN");
    assert.match(verdictOf(report, "QUIET").evidence, /no trades in the last 24h/);
  });

  it("says volume is unreported rather than zero when CMC gives none", () => {
    const report = assessAsset(asset([wrapper("A", 632.5), wrapper("B", 632.6), wrapper("UNKNOWN", 632.49, null)]));
    assert.equal(verdictOf(report, "UNKNOWN").verdict, "THIN");
    assert.match(verdictOf(report, "UNKNOWN").evidence, /no volume reported/);
    assert.doesNotMatch(verdictOf(report, "UNKNOWN").evidence, /no trades/);
  });
});

describe("assessAsset: different unit", () => {
  it("recognises a wrapper priced per gram against per troy ounce", () => {
    const report = assessAsset(asset([wrapper("OZ1", 3622), wrapper("OZ2", 3626), wrapper("OZ3", 3629), wrapper("GRAM", 116.68)]));
    const gram = verdictOf(report, "GRAM");
    assert.equal(gram.verdict, "DIFFERENT_UNIT");
    assert.equal(gram.unit?.label, "grams per troy ounce");
    assert.ok(gram.ratio !== null && Math.abs(1 / gram.ratio - 31.1) < 0.1);
  });

  it("names the closest unit when tolerance bands overlap", () => {
    const report = assessAsset(asset([wrapper("A", 1), wrapper("B", 1), wrapper("KG", 32)]));
    assert.equal(verdictOf(report, "KG").unit?.label, "troy ounces per kilogram");
  });

  it("recognises a tenfold unit basis", () => {
    const report = assessAsset(asset([wrapper("A", 57.2), wrapper("B", 57.4), wrapper("TEN", 576)]));
    const ten = verdictOf(report, "TEN");
    assert.equal(ten.verdict, "DIFFERENT_UNIT");
    assert.equal(ten.unit?.factor, 10);
  });

  it("trusts a named unit even when the wrapper does not trade", () => {
    const report = assessAsset(asset([wrapper("A", 42.85), wrapper("B", 42.9), wrapper("GRAMS", 1.39, 0)]));
    assert.equal(verdictOf(report, "GRAMS").verdict, "DIFFERENT_UNIT");
  });

  it("recognises an integer share ratio when the wrapper trades", () => {
    const report = assessAsset(asset([wrapper("A", 223.45), wrapper("B", 223.54), wrapper("THIRD", 73.27, 8579)]));
    const third = verdictOf(report, "THIRD");
    assert.equal(third.verdict, "DIFFERENT_UNIT");
    assert.deepEqual(third.unit, { kind: "share_ratio", factor: 3, label: "3 : 1 share basis" });
  });

  it("does not read a share ratio into a wrapper with no trades", () => {
    const report = assessAsset(asset([wrapper("A", 84.1), wrapper("B", 84.2), wrapper("DEAD", 1414.95, 0)]));
    assert.equal(verdictOf(report, "DEAD").verdict, "STALE");
  });
});

describe("assessAsset: off the consensus", () => {
  it("calls an off-consensus wrapper with no trades and no named unit stale", () => {
    const report = assessAsset(asset([wrapper("A", 359.4), wrapper("B", 359.9), wrapper("HL", 201.96, 0)]));
    const hl = verdictOf(report, "HL");
    assert.equal(hl.verdict, "STALE");
    assert.equal(hl.unit, null);
    assert.match(hl.evidence, /no trades in the last 24h/);
  });

  it("calls an off-consensus wrapper with unreported volume stale and says so", () => {
    const report = assessAsset(asset([wrapper("A", 359.4), wrapper("B", 359.9), wrapper("HL", 201.96, null)]));
    assert.equal(verdictOf(report, "HL").verdict, "STALE");
    assert.match(verdictOf(report, "HL").evidence, /no volume reported/);
  });

  it("calls an off-consensus wrapper that trades and matches no unit divergent", () => {
    const report = assessAsset(asset([wrapper("A", 131.8), wrapper("B", 131.9), wrapper("PRE", 507.95, 298122)]));
    assert.equal(verdictOf(report, "PRE").verdict, "DIVERGENT");
  });
});

describe("assessAsset: consensus", () => {
  it("takes the price level more wrappers agree on, even against higher volume", () => {
    const report = assessAsset(asset([wrapper("X", 131.68, 1854), wrapper("D", 133.77, 0), wrapper("ON", 1344.27, 9069)]));
    assert.ok(report.consensus && Math.abs(report.consensus.price - 132.725) < 1e-9);
    assert.equal(verdictOf(report, "ON").verdict, "DIFFERENT_UNIT");
    assert.equal(verdictOf(report, "X").verdict, "SAME_UNIT");
  });

  it("does not let two wrappers 30% apart agree with each other", () => {
    const report = assessAsset(asset([wrapper("RH", 12.13, 0), wrapper("X", 9.29, 1104)]));
    assert.equal(report.consensus?.price, 9.29);
    assert.equal(report.consensus?.agreeing, 1);
    assert.equal(verdictOf(report, "RH").verdict, "STALE");
  });

  it("accepts a lone wrapper as reference only when it is the only one that trades", () => {
    const report = assessAsset(asset([wrapper("RH", 5.13, 0), wrapper("B", 3.71, 1660163)]));
    assert.equal(report.consensus?.price, 3.71);
    assert.equal(report.consensus?.basis, "only_traded");
    assert.match(verdictOf(report, "RH").evidence, /only traded wrapper/);
  });

  it("gives no consensus when lone wrappers disagree and none trades", () => {
    const report = assessAsset(asset([wrapper("A", 100, null), wrapper("B", 3110, null)]));
    assert.equal(report.consensus, null);
    assert.deepEqual(report.wrappers.map((w) => w.verdict), ["NO_CONSENSUS", "NO_CONSENSUS"]);
    assert.match(verdictOf(report, "A").evidence, /no reference price/);
  });

  it("gives no consensus when lone wrappers disagree and both trade", () => {
    const report = assessAsset(asset([wrapper("A", 100, 50), wrapper("B", 300, 5000)]));
    assert.equal(report.consensus, null);
  });

  it("gives no consensus when two price levels have equal support", () => {
    const report = assessAsset(asset([wrapper("A", 100, 0), wrapper("B", 101, 0), wrapper("C", 1000, 0), wrapper("D", 1010, 0)]));
    assert.equal(report.consensus, null);
  });

  it("breaks equal wrapper counts by 24h volume", () => {
    const report = assessAsset(asset([wrapper("A", 100, 10), wrapper("B", 101, 10), wrapper("C", 1000, 900), wrapper("D", 1010, 900)]));
    assert.ok(report.consensus && report.consensus.price > 900);
  });

  it("counts as agreeing exactly the wrappers it judges in the same unit", () => {
    const report = assessAsset(asset([wrapper("A", 80), wrapper("B", 80.1), wrapper("C", 80.2), wrapper("D", 100), wrapper("E", 125)]));
    const inside = report.wrappers.filter((w) => w.verdict === "SAME_UNIT" || w.verdict === "THIN").length;
    assert.equal(report.consensus?.agreeing, inside);
    assert.equal(verdictOf(report, "E").verdict, "DIVERGENT");
  });
});

describe("assessAsset: missing data", () => {
  it("keeps a missing price as no price, never zero", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 100.5), wrapper("NULL", null), wrapper("ZERO", 0)]));
    assert.equal(verdictOf(report, "NULL").verdict, "NO_PRICE");
    assert.equal(verdictOf(report, "NULL").ratio, null);
    assert.match(verdictOf(report, "NULL").evidence, /no price/);
    assert.equal(verdictOf(report, "ZERO").verdict, "NO_PRICE");
    assert.match(verdictOf(report, "ZERO").evidence, /\$0\.00/);
    assert.equal(report.consensus?.priced, 2);
  });

  it("cannot compare a single priced wrapper", () => {
    const report = assessAsset(asset([wrapper("ONLY", 42.9), wrapper("NULL", null)]));
    assert.equal(report.consensus, null);
    assert.equal(verdictOf(report, "ONLY").verdict, "NO_PEERS");
    assert.equal(verdictOf(report, "NULL").verdict, "NO_PRICE");
  });
});

describe("assessAsset: CMC average", () => {
  it("flags a CMC average that sits off the consensus", () => {
    const report = assessAsset(asset([wrapper("X", 131.68, 1854), wrapper("D", 133.77, 0), wrapper("ON", 1344.27, 9069)], 1138.5));
    assert.equal(report.cmcAverage.misleading, true);
    assert.ok(report.cmcAverage.ratio !== null && report.cmcAverage.ratio > 8);
  });

  it("does not flag a CMC average close to the consensus", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 101)], 100.4));
    assert.equal(report.cmcAverage.misleading, false);
  });

  it("leaves the CMC average unjudged when it is missing", () => {
    const report = assessAsset(asset([wrapper("A", 100), wrapper("B", 101)], null));
    assert.deepEqual(report.cmcAverage, { value: null, ratio: null, misleading: false });
  });
});

describe("assessAsset: shape", () => {
  it("returns wrappers in input order and does not mutate the input", () => {
    const input = asset(Object.freeze([wrapper("B", 101), wrapper("A", 100), wrapper("C", 300, 0)]));
    Object.freeze(input);
    const report = assessAsset(input);
    assert.deepEqual(report.wrappers.map((w) => w.wrapper.symbol), ["B", "A", "C"]);
  });

  it("writes an evidence row for every verdict", () => {
    const report = assessAsset(asset([wrapper("OZ1", 3622), wrapper("OZ2", 3626), wrapper("GRAM", 116.68), wrapper("NULL", null)]));
    for (const w of report.wrappers) assert.ok(w.evidence.length > 0, `${w.wrapper.symbol} has no evidence`);
    assert.match(verdictOf(report, "GRAM").evidence, /\$116\.68/);
    assert.match(verdictOf(report, "GRAM").evidence, /grams per troy ounce/);
    assert.match(verdictOf(report, "GRAM").evidence, /1 token is 1 gram where the others are 1 troy ounce/);
    assert.match(verdictOf(report, "GRAM").evidence, /2 of 3 priced wrappers/);
  });
});
