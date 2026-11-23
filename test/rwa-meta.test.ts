import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseIssuerPage, parseIssuersList, parseRwaInfo } from "../src/cmc/meta.ts";
import { parseQuotesLatest } from "../src/cmc/quotes.ts";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
}

describe("parseRwaInfo", () => {
  it("reads the listing facts of the underlying from a real response", () => {
    const info = parseRwaInfo(fixture("rwa-info.json"));
    assert.deepEqual(info.get(3), { primaryExchange: "Nasdaq", cik: "0000320193", website: "https://www.apple.com", founded: info.get(3)?.founded ?? null });
    assert.deepEqual(info.get(1), { primaryExchange: null, cik: null, website: null, founded: null });
  });

  it("throws on an API error", () => {
    assert.throws(() => parseRwaInfo({ status: { error_code: "1006", error_message: "plan" } }), /1006/);
  });
});

describe("parseIssuersList", () => {
  it("reads every issuer from a real response", () => {
    const page = parseIssuersList(fixture("rwa-issuers-list.json"));
    assert.equal(page.issuers.length, 25);
    assert.equal(page.hasMore, false);
    const ondo = page.issuers.find((i) => i.name === "Ondo Assets");
    assert.ok(ondo);
    assert.equal(typeof ondo.issuerId, "string");
    assert.ok(ondo.numTokens > 0);
  });
});

describe("parseIssuerPage", () => {
  it("reads the tokens of one issuer from a real response", () => {
    const page = parseIssuerPage(fixture("rwa-issuer.json"));
    assert.equal(page.name, "Backed Assets");
    assert.equal(page.tokens.length, 12);
    assert.deepEqual(page.tokens[0], { cryptoId: 36989, symbol: "COINX", name: "Coinbase tokenized stock (xStock)", rwaId: 82 });
    assert.equal(page.hasMore, true);
  });
});

describe("parseQuotesLatest issuer id", () => {
  it("keeps the issuer id of each wrapper", () => {
    const gold = parseQuotesLatest(fixture("quotes-latest.json")).find((a) => a.symbol === "GOLD");
    const paxg = gold?.wrappers.find((w) => w.symbol === "PAXG");
    assert.equal(typeof paxg?.issuerId, "string");
  });
});
