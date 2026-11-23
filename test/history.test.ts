import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assessAsset } from "../src/engine/assess.ts";
import { parseOhlcvHistory } from "../src/cmc/history.ts";
import { parseQuotesLatest } from "../src/cmc/quotes.ts";
import type { Asset, DailyClose, PriceHistory, Wrapper, WrapperVerdict } from "../src/engine/types.ts";

function wrapper(cryptoId: number, symbol: string, price: number, volume24h: number | null = 1000): Wrapper {
  return { cryptoId, symbol, name: symbol, issuer: `${symbol} issuer`, issuerId: null, price, marketCap: 1000, volume24h };
}

function asset(wrappers: readonly Wrapper[]): Asset {
  return { rwaId: 1, symbol: "TEST", name: "Test", assetType: "stock", cmcAverage: null, wrappers };
}

function series(closes: readonly number[]): readonly DailyClose[] {
  return closes.map((close, i) => ({ day: `2026-11-${String(i + 1).padStart(2, "0")}`, close }));
}

function flat(value: number, days = 30): readonly DailyClose[] {
  return series(Array.from({ length: days }, () => value));
}

function verdictOf(wrappers: readonly WrapperVerdict[], symbol: string): WrapperVerdict {
  const found = wrappers.find((w) => w.wrapper.symbol === symbol);
  assert.ok(found, `no verdict for ${symbol}`);
  return found;
}

const peers = [wrapper(1, "A", 57.3), wrapper(2, "B", 57.4)];

describe("assessAsset with price history", () => {
  it("confirms a different unit when the ratio held for 30 days", () => {
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(Array.from({ length: 30 }, (_, i) => 570 + (i % 3)))],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "TEN", 576)]), history);
    const ten = verdictOf(report.wrappers, "TEN");
    assert.equal(ten.verdict, "DIFFERENT_UNIT");
    assert.equal(ten.history?.days, 30);
    assert.ok(ten.history && ten.history.max / ten.history.min < 1.01);
    assert.match(ten.evidence, /on 30 of 30 days/);
  });

  it("calls a price that swings between levels unreliable even when today matches a unit", () => {
    const closes = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 250 : 600));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "FLIP", 576)]), history);
    const flip = verdictOf(report.wrappers, "FLIP");
    assert.equal(flip.verdict, "UNRELIABLE_PRICE");
    assert.equal(flip.unit, null);
    assert.match(flip.evidence, /off its usual/);
  });

  it("keeps a wrapper that agrees today in the same unit and says its price swung this month", () => {
    const closes = Array.from({ length: 30 }, (_, i) => (i >= 5 && i < 15 ? 30 : 57));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "LATE", 57.1)]), history);
    const late = verdictOf(report.wrappers, "LATE");
    assert.equal(late.verdict, "SAME_UNIT");
    assert.match(late.evidence, /off its usual level on \d+ of 30 days/);
  });

  it("names a price that switches level on weekends", () => {
    const closes = Array.from({ length: 30 }, (_, i) => {
      const weekday = new Date(Date.UTC(2026, 10, i + 1)).getUTCDay();
      return weekday === 0 || weekday === 6 ? 570 : 240;
    });
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "WKND", 575)]), history);
    const w = verdictOf(report.wrappers, "WKND");
    assert.equal(w.verdict, "UNRELIABLE_PRICE");
    assert.ok(w.history?.weekend);
    assert.ok(w.history && w.history.weekend && Math.abs(w.history.weekend.weekend - 10) < 0.2);
    assert.match(w.evidence, /on weekends/);
    assert.match(w.evidence, /on weekdays/);
  });

  it("prefers a peer that trades and names its issuer in the evidence", () => {
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [4, flat(57.1)],
      [3, flat(570)],
    ]);
    const report = assessAsset(asset([wrapper(4, "QUIET", 57.2, 0), wrapper(1, "A", 57.3), wrapper(3, "TEN", 576)]), history);
    const ten = verdictOf(report.wrappers, "TEN");
    assert.equal(ten.history?.peerSymbol, "A");
    assert.match(ten.evidence, /against A \(A issuer\)/);
  });

  it("says a steady different unit leaves the value of a holding intact", () => {
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, flat(570)],
    ]);
    const ten = verdictOf(assessAsset(asset([...peers, wrapper(3, "TEN", 576)]), history).wrappers, "TEN");
    assert.match(ten.evidence, /1 token counts as 10 of the others/);
    assert.match(ten.evidence, /CoinMarketCap prices it per token/);
  });

  it("words a share ratio as consistent with, not proven", () => {
    const history: PriceHistory = new Map([
      [1, flat(223)],
      [2, flat(223.5)],
      [3, flat(74.4)],
    ]);
    const third = verdictOf(assessAsset(asset([wrapper(1, "A", 223.4), wrapper(2, "B", 223.5), wrapper(3, "THIRD", 74.5, 0)]), history).wrappers, "THIRD");
    assert.match(third.evidence, /consistent with 3 tokens to 1 of the others/);
  });

  it("trusts a share ratio that held for the month even without trades today", () => {
    const history: PriceHistory = new Map([
      [1, flat(223)],
      [2, flat(223.5)],
      [3, flat(74.4)],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 223.4), wrapper(2, "B", 223.5), wrapper(3, "THIRD", 74.5, 0)]), history);
    const third = verdictOf(report.wrappers, "THIRD");
    assert.equal(third.verdict, "DIFFERENT_UNIT");
    assert.equal(third.unit?.factor, 3);
  });

  it("keeps a steady gap that matches no unit divergent and says it held", () => {
    const history: PriceHistory = new Map([
      [1, flat(131.8)],
      [2, flat(131.9)],
      [3, flat(512)],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 131.8), wrapper(2, "B", 131.9), wrapper(3, "PRE", 508, 298122)]), history);
    const pre = verdictOf(report.wrappers, "PRE");
    assert.equal(pre.verdict, "DIVERGENT");
    assert.match(pre.evidence, /on 30 of 30 days/);
  });

  it("calls a steady gap with no trades stale and keeps the history in the evidence", () => {
    const history: PriceHistory = new Map([
      [1, flat(255)],
      [2, flat(255.4)],
      [3, flat(203)],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 255), wrapper(2, "B", 255.4), wrapper(3, "HL", 202.95, 0)]), history);
    const hl = verdictOf(report.wrappers, "HL");
    assert.equal(hl.verdict, "STALE");
    assert.match(hl.evidence, /on 30 of 30 days/);
  });

  it("ignores a history shorter than the minimum and falls back to today", () => {
    const history: PriceHistory = new Map([
      [1, flat(57, 5)],
      [2, flat(57.2, 5)],
      [3, series([250, 600, 250, 600, 250])],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "TEN", 576)]), history);
    const ten = verdictOf(report.wrappers, "TEN");
    assert.equal(ten.verdict, "DIFFERENT_UNIT");
    assert.equal(ten.history, null);
  });

  it("compares only days on which a peer has a close, never the wrapper with itself", () => {
    const history: PriceHistory = new Map([
      [1, series([57, 57, 57])],
      [3, flat(570)],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 57.3), wrapper(2, "B", 57.4), wrapper(3, "TEN", 576)]), history);
    assert.equal(verdictOf(report.wrappers, "TEN").history, null);
    assert.equal(verdictOf(report.wrappers, "A").history, null);
  });

  it("judges stability against the steadiest peer, so a split in some peers does not hide a steady unit", () => {
    const before = Array.from({ length: 27 }, () => 750);
    const history: PriceHistory = new Map([
      [1, series([...before, 81, 81, 84])],
      [2, series([...before, 81, 81, 84])],
      [4, series([...Array.from({ length: 27 }, () => 93.5), 81, 81, 84])],
      [5, series([...Array.from({ length: 27 }, () => 93.6), 81, 81, 84])],
      [3, series([...before, 650, 650, 672])],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 84), wrapper(2, "B", 84.1), wrapper(4, "C", 84.2), wrapper(5, "D", 84.2), wrapper(3, "ON", 672)]), history);
    const on = verdictOf(report.wrappers, "ON");
    assert.equal(on.verdict, "DIFFERENT_UNIT");
    assert.equal(on.unit?.factor, 8);
    assert.match(on.evidence, /against (C|D)/);
  });

  it("calls a wrapper unreliable only when it swings against every peer", () => {
    const flip = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 250 : 600));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, series(Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 25 : 60)))],
      [3, series(flip)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "FLIP", 576)]), history);
    assert.equal(verdictOf(report.wrappers, "FLIP").verdict, "DIFFERENT_UNIT");
  });

  it("does not call a wrapper unreliable for one or two spikes", () => {
    const closes = Array.from({ length: 30 }, (_, i) => (i === 7 || i === 19 ? 220 : 57.1));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "SPIKE", 57.1)]), history);
    const spike = verdictOf(report.wrappers, "SPIKE");
    assert.equal(spike.verdict, "SAME_UNIT");
    assert.equal(spike.history?.offDays, 2);
  });

  it("counts the days a price sat away from its usual level", () => {
    const closes = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 250 : 600));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const flip = verdictOf(assessAsset(asset([...peers, wrapper(3, "FLIP", 576)]), history).wrappers, "FLIP");
    assert.equal(flip.history?.offDays, 30);
    assert.match(flip.evidence, /on 30 of 30 days/);
  });

  it("treats one move to a new level as a basis change, not an unreliable price", () => {
    const closes = Array.from({ length: 30 }, (_, i) => (i < 15 ? 30 : 57));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, series(closes)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "MOVED", 57.1)]), history);
    assert.equal(verdictOf(report.wrappers, "MOVED").verdict, "SAME_UNIT");
  });

  it("does not blame a steady wrapper when its only peer is the one jumping", () => {
    const jumpy = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 25 : 60));
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, series(jumpy)],
    ]);
    const report = assessAsset(asset([wrapper(1, "STEADY", 57.3), wrapper(2, "JUMPY", 57.4)]), history);
    assert.notEqual(verdictOf(report.wrappers, "STEADY").verdict, "UNRELIABLE_PRICE");
    assert.doesNotMatch(verdictOf(report.wrappers, "STEADY").evidence, /off its usual level/);
    assert.match(verdictOf(report.wrappers, "JUMPY").evidence, /off its usual level/);
  });

  it("calls a frozen price stale, not unreliable", () => {
    const rising = Array.from({ length: 30 }, (_, i) => 7 + i * 0.1);
    const history: PriceHistory = new Map([
      [1, series(rising)],
      [2, series(rising.map((x) => x * 1.001))],
      [3, flat(9.63)],
    ]);
    const report = assessAsset(asset([wrapper(1, "A", 9.9), wrapper(2, "B", 9.91), wrapper(3, "FROZEN", 9.63 * 1.4, 0)]), history);
    assert.equal(verdictOf(report.wrappers, "FROZEN").verdict, "STALE");
  });

  it("does not call a unit when today's ratio left the usual level", () => {
    const history: PriceHistory = new Map([
      [1, flat(57)],
      [2, flat(57.2)],
      [3, flat(570)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "TODAY_OFF", 57.3 * 16, 1000)]), history);
    assert.notEqual(verdictOf(report.wrappers, "TODAY_OFF").verdict, "DIFFERENT_UNIT");
  });

  it("prefers the pair with fewer off days over a longer pair with more", () => {
    const longPeer = Array.from({ length: 30 }, (_, i) => (i < 3 ? 20 : 57));
    const history: PriceHistory = new Map([
      [1, series(longPeer)],
      [2, flat(57.2, 12)],
      [3, flat(570)],
    ]);
    const report = assessAsset(asset([...peers, wrapper(3, "TEN", 572)]), history);
    const ten = verdictOf(report.wrappers, "TEN");
    assert.equal(ten.history?.peerSymbol, "B");
    assert.equal(ten.verdict, "DIFFERENT_UNIT");
  });

  it("leaves history empty when none is given", () => {
    const report = assessAsset(asset([...peers, wrapper(3, "TEN", 576)]));
    assert.equal(verdictOf(report.wrappers, "TEN").history, null);
  });
});

describe("parseOhlcvHistory", () => {
  it("reads daily closes keyed by crypto id", () => {
    const body = {
      status: { error_code: 0 },
      data: {
        "7": { id: 7, quotes: [{ time_open: "2026-11-20T00:00:00.000Z", quote: { USD: { close: 1.5 } } }, { time_open: "2026-11-21T00:00:00.000Z", quote: { USD: { close: null } } }] },
        "8": { id: 8, quotes: [] },
      },
    };
    const history = parseOhlcvHistory(body);
    assert.deepEqual(history.get(7), [{ day: "2026-11-20", close: 1.5 }]);
    assert.equal(history.has(8), false);
  });

  it("reads the unkeyed shape CMC returns for a single id", () => {
    const body = { status: { error_code: 0 }, data: { id: 7, quotes: [{ time_open: "2026-11-20T00:00:00.000Z", quote: { USD: { close: 2 } } }] } };
    assert.deepEqual(parseOhlcvHistory(body).get(7), [{ day: "2026-11-20", close: 2 }]);
  });

  it("throws on an unexpected quote shape", () => {
    const body = { status: { error_code: 0 }, data: { "7": { id: 7, quotes: [{ time_open: 5, quote: {} }] } } };
    assert.throws(() => parseOhlcvHistory(body), /time_open/);
  });
});

describe("verdicts with real 30-day history of 2026-11-23", () => {
  const assets = parseQuotesLatest(JSON.parse(readFileSync(new URL("./fixtures/quotes-latest.json", import.meta.url), "utf8")));
  const history = parseOhlcvHistory(JSON.parse(readFileSync(new URL("./fixtures/ohlcv-historical.json", import.meta.url), "utf8")));
  const reportFor = (symbol: string) => {
    const found = assets.find((a) => a.symbol === symbol);
    assert.ok(found);
    return assessAsset(found, history);
  };

  it("keeps the gold gram wrappers as a different unit", () => {
    assert.equal(verdictOf(reportFor("GOLD").wrappers, "CGO").verdict, "DIFFERENT_UNIT");
    assert.equal(verdictOf(reportFor("GOLD").wrappers, "VNXAU").verdict, "DIFFERENT_UNIT");
  });

  it("keeps the KLA tenfold wrapper as a different unit", () => {
    assert.equal(verdictOf(reportFor("KLAC").wrappers, "KLACon").verdict, "DIFFERENT_UNIT");
  });

  it("turns the Netflix Ondo wrapper from a tenfold unit into an unreliable price", () => {
    assert.equal(verdictOf(reportFor("NFLX").wrappers, "NFLXon").verdict, "UNRELIABLE_PRICE");
  });

  it("keeps the silver gram wrapper as grams when only its peer jumped", () => {
    const grams = verdictOf(reportFor("SILVER").wrappers, "GRAMS");
    assert.equal(grams.verdict, "DIFFERENT_UNIT");
    assert.equal(grams.unit?.label, "grams per troy ounce");
  });
});
