import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseInfo } from "../src/cmc/info.ts";

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/cryptocurrency-info.json", import.meta.url), "utf8"));

describe("parseInfo", () => {
  it("lists every chain address of a wrapper from a real response", () => {
    const entries = parseInfo(fixture).filter((e) => e.cryptoId === 38032);
    assert.equal(entries.length, 4);
    assert.ok(entries.some((e) => e.platform === "Ethereum" && e.address === "0x032deC3372F25C41EA8054B4987a7c4832CDB338"));
    assert.ok(entries.some((e) => e.platform === "Solana" && e.address === "g4KnPrxPLeeKkwvDmZFMtYQPM64eHeShbD55vK6ondo"));
  });

  it("keeps one entry per chain when the same address is deployed on several", () => {
    const klacx = parseInfo(fixture).filter((e) => e.cryptoId === 40131 && e.address.toLowerCase() === "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913");
    assert.deepEqual([...new Set(klacx.map((e) => e.platform))].sort(), ["BNB Smart Chain (BEP20)", "Ethereum", "Ink", "Mantle"]);
  });

  it("treats a coin with no contract_address field as having no contracts", () => {
    const body = { status: { error_code: 0 }, data: { "7": { id: 7, symbol: "X" } } };
    assert.deepEqual(parseInfo(body), []);
  });

  it("throws on an API error", () => {
    assert.throws(() => parseInfo({ status: { error_code: 400, error_message: "Invalid value for 'id'" } }), /400/);
  });

  it("throws when a contract entry has no platform name", () => {
    const body = { status: { error_code: 0 }, data: { "7": { id: 7, contract_address: [{ contract_address: "0xabc", platform: {} }] } } };
    assert.throws(() => parseInfo(body), /platform/);
  });
});
