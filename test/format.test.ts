import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatRatio, formatUsd } from "../src/engine/format.ts";

describe("formatUsd", () => {
  it("keeps cents for ordinary prices", () => {
    assert.equal(formatUsd(116.68), "$116.68");
    assert.equal(formatUsd(3625.9412), "$3,625.94");
  });

  it("keeps significant digits for prices under a dollar", () => {
    assert.equal(formatUsd(0.012346), "$0.01235");
  });
});

describe("formatRatio", () => {
  it("shows small deviations as a signed percent", () => {
    assert.equal(formatRatio(1.27), "+27.0%");
    assert.equal(formatRatio(0.561), "-43.9%");
  });

  it("never prints a negative zero", () => {
    assert.equal(formatRatio(0.9996), "0.0%");
    assert.equal(formatRatio(1.0004), "0.0%");
  });

  it("shows large multiples as a factor", () => {
    assert.equal(formatRatio(10.05), "×10.05");
  });

  it("shows large fractions as one over a factor", () => {
    assert.equal(formatRatio(1 / 31.08), "×1/31.08");
  });
});
