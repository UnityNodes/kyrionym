import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assessAsset } from "../src/engine/assess.ts";
import { judgePositions } from "../src/positions.ts";
import type { Asset, Wrapper } from "../src/engine/types.ts";
import type { Holding } from "../src/wallet/types.ts";

function wrapper(cryptoId: number, symbol: string, price: number | null, volume24h: number | null = 1000): Wrapper {
  return { cryptoId, symbol, name: symbol, issuer: `${symbol} issuer`, issuerId: null, price, marketCap: 1000, volume24h };
}

const gold: Asset = {
  rwaId: 1,
  symbol: "GOLD",
  name: "Gold",
  assetType: "commodity",
  cmcAverage: 3622,
  wrappers: [wrapper(5176, "XAUt", 3622), wrapper(4705, "PAXG", 3624), wrapper(20245, "CGO", 116.68), wrapper(9, "DEAD", null)],
};

const reports = [assessAsset(gold)];

function holding(cryptoIds: readonly number[], amount: number): Holding {
  return { chainKey: "ethereum", contract: "0xabc", cryptoIds, amount };
}

describe("judgePositions", () => {
  it("attaches the wrapper verdict and the value of the position", () => {
    const [position] = judgePositions([holding([4705], 2)], reports).positions;
    assert.ok(position);
    assert.equal(position.asset.symbol, "GOLD");
    assert.equal(position.verdict.verdict, "SAME_UNIT");
    assert.equal(position.valueUsd, 7248);
  });

  it("states a different-unit position in the consensus unit", () => {
    const [position] = judgePositions([holding([20245], 10)], reports).positions;
    assert.ok(position);
    assert.equal(position.verdict.verdict, "DIFFERENT_UNIT");
    assert.ok(position.inConsensusUnits !== null && Math.abs(position.inConsensusUnits - 10 / 31.06) < 0.01);
  });

  it("leaves value unknown when the wrapper has no price", () => {
    const [position] = judgePositions([holding([9], 5)], reports).positions;
    assert.ok(position);
    assert.equal(position.valueUsd, null);
    assert.equal(position.inConsensusUnits, null);
  });

  it("marks a contract claimed by more than one wrapper as ambiguous", () => {
    const { positions } = judgePositions([holding([4705, 5176], 1)], reports);
    assert.equal(positions.length, 2);
    assert.ok(positions.every((p) => p.ambiguousContract));
  });

  it("values a token that scales its displayed balance by its raw amount when CMC prices the raw token", () => {
    const sndk: Asset = {
      rwaId: 2, symbol: "SNDK", name: "SanDisk", assetType: "stock", cmcAverage: null,
      wrappers: [wrapper(11, "SNDKB", 85), wrapper(12, "SNDKc", 85.2), wrapper(13, "SNDKbp", 680)],
    };
    const [position] = judgePositions([{ chainKey: "solana", contract: "Mint", cryptoIds: [13], amount: 8, rawAmount: 1 }], [assessAsset(sndk)]).positions;
    assert.ok(position);
    assert.equal(position.verdict.verdict, "DIFFERENT_UNIT");
    assert.equal(position.balanceScale, 8);
    assert.equal(position.valueUsd, 680);
  });

  it("keeps displayed amount times price when the scale does not match the unit", () => {
    const [position] = judgePositions([{ chainKey: "solana", contract: "Mint", cryptoIds: [4705], amount: 4, rawAmount: 1 }], reports).positions;
    assert.ok(position);
    assert.equal(position.balanceScale, 4);
    assert.equal(position.valueUsd, 4 * 3624);
  });

  it("reports no scale for a plain balance", () => {
    const [position] = judgePositions([holding([4705], 2)], reports).positions;
    assert.equal(position?.balanceScale, null);
  });

  it("returns a holding whose wrapper is in no asset report as unmatched", () => {
    const orphan = holding([123456], 1);
    const result = judgePositions([orphan], reports);
    assert.deepEqual(result.positions, []);
    assert.deepEqual(result.unmatched, [orphan]);
  });
});
