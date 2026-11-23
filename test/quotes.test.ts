import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseQuotesLatest } from "../src/cmc/quotes.ts";
import { assessAsset } from "../src/engine/assess.ts";

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/quotes-latest.json", import.meta.url), "utf8"));

function reportFor(symbol: string) {
  const found = parseQuotesLatest(fixture).find((a) => a.symbol === symbol);
  assert.ok(found, `fixture has no ${symbol}`);
  return assessAsset(found);
}

function verdictOf(symbol: string, wrapperSymbol: string, issuer?: string) {
  const found = reportFor(symbol).wrappers.find((w) => w.wrapper.symbol === wrapperSymbol && (issuer === undefined || w.wrapper.issuer === issuer));
  assert.ok(found, `${symbol} has no wrapper ${wrapperSymbol}`);
  return found;
}

describe("parseQuotesLatest", () => {
  it("maps a real quotes/latest response into assets with wrappers", () => {
    const assets = parseQuotesLatest(fixture);
    const gold = assets.find((a) => a.symbol === "GOLD");
    assert.ok(gold);
    assert.equal(gold.rwaId, 1);
    assert.equal(gold.assetType, "commodity");
    const paxg = gold.wrappers.find((w) => w.symbol === "PAXG");
    assert.ok(paxg);
    assert.equal(paxg.cryptoId, 4705);
    assert.equal(paxg.issuer, "Paxos");
  });

  it("keeps a null price as null", () => {
    const silver = parseQuotesLatest(fixture).find((a) => a.symbol === "SILVER");
    assert.ok(silver?.wrappers.some((w) => w.price === null));
  });

  it("keeps a wrapper whose symbol and name are null", () => {
    const silver = parseQuotesLatest(fixture).find((a) => a.symbol === "SILVER");
    const unnamed = silver?.wrappers.find((w) => w.cryptoId === 39318);
    assert.ok(unnamed);
    assert.equal(unnamed.symbol, null);
    assert.equal(unnamed.name, null);
  });

  it("throws on an API error status", () => {
    assert.throws(() => parseQuotesLatest({ status: { error_code: "1006", error_message: "plan" } }), /1006/);
  });

  it("throws when the asset list is missing", () => {
    assert.throws(() => parseQuotesLatest({ status: { error_code: "0" }, data: {} }), /rwa_assets/);
  });

  it("throws when a token has no crypto_id", () => {
    const body = { status: { error_code: "0" }, data: { rwa_assets: [{ rwa_id: 1, symbol: "X", name: "X", asset_type: "stock", average_tokenized_price: 1, tokens: [{ symbol: "T", price: 1 }] }] } };
    assert.throws(() => parseQuotesLatest(body), /crypto_id/);
  });

  it("throws when an asset has no tokens field", () => {
    const body = { status: { error_code: "0" }, data: { rwa_assets: [{ rwa_id: 1, symbol: "X", name: "X", asset_type: "stock", average_tokenized_price: 1 }] } };
    assert.throws(() => parseQuotesLatest(body), /tokens/);
  });

  it("throws when a price arrives as a string instead of a number or null", () => {
    const token = { crypto_id: 1, symbol: "T", name: "T", issuer_name: "I", price: "1.5", market_cap: null, volume_24h: null };
    const body = { status: { error_code: "0" }, data: { rwa_assets: [{ rwa_id: 1, symbol: "X", name: "X", asset_type: "stock", average_tokenized_price: 1, tokens: [token] }] } };
    assert.throws(() => parseQuotesLatest(body), /price/);
  });

  it("throws when a numeric field is missing entirely", () => {
    const token = { crypto_id: 1, symbol: "T", name: "T", issuer_name: "I", price: 1, market_cap: null };
    const body = { status: { error_code: "0" }, data: { rwa_assets: [{ rwa_id: 1, symbol: "X", name: "X", asset_type: "stock", average_tokenized_price: 1, tokens: [token] }] } };
    assert.throws(() => parseQuotesLatest(body), /volume_24h/);
  });

  it("accepts a numeric zero error code", () => {
    assert.deepEqual(parseQuotesLatest({ status: { error_code: 0 }, data: { rwa_assets: [] } }), []);
  });
});

describe("verdicts on the real response of 2026-11-23", () => {
  it("finds both gold wrappers priced per gram", () => {
    assert.equal(verdictOf("GOLD", "CGO").verdict, "DIFFERENT_UNIT");
    assert.equal(verdictOf("GOLD", "VNXAU").verdict, "DIFFERENT_UNIT");
    assert.equal(verdictOf("GOLD", "CGO").unit?.label, "grams per troy ounce");
  });

  it("keeps the ounce gold wrappers as the same unit", () => {
    assert.equal(verdictOf("GOLD", "XAUt").verdict, "SAME_UNIT");
    assert.equal(verdictOf("GOLD", "PAXG").verdict, "SAME_UNIT");
  });

  it("finds the tenfold Netflix wrapper", () => {
    const nflx = verdictOf("NFLX", "NFLXon");
    assert.equal(nflx.verdict, "DIFFERENT_UNIT");
    assert.equal(nflx.unit?.factor, 10);
  });

  it("calls the Hyperliquid Tesla wrapper stale", () => {
    assert.equal(verdictOf("TSLA", "TSLA", "Hyperliquid Assets").verdict, "STALE");
  });

  it("shows the CMC KLAC average describes no wrapper", () => {
    assert.equal(reportFor("KLAC").cmcAverage.misleading, true);
  });

  it("finds the silver wrapper priced per gram", () => {
    assert.equal(verdictOf("SILVER", "GRAMS").verdict, "DIFFERENT_UNIT");
  });
});
