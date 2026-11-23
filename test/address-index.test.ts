import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAddressIndex, contractsOn, lookup } from "../src/wallet/address-index.ts";
import type { Chain, ContractEntry } from "../src/wallet/types.ts";

const CHAINS: readonly Chain[] = [
  { key: "ethereum", name: "Ethereum", kind: "evm", cmcPlatform: "Ethereum", rpc: "https://eth.example", chainId: 1 },
  { key: "ink", name: "Ink", kind: "evm", cmcPlatform: "Ink", rpc: "https://ink.example", chainId: 57073 },
  { key: "solana", name: "Solana", kind: "solana", cmcPlatform: "Solana", rpc: "https://sol.example", chainId: null },
];

const entries: readonly ContractEntry[] = [
  { cryptoId: 40131, platform: "Ethereum", address: "0xB7E2e3ef9f5c6b72a162ffc76382e4477a44d913" },
  { cryptoId: 40131, platform: "Ink", address: "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913" },
  { cryptoId: 40131, platform: "Solana", address: "Xsw2uU1i8tHjbgstUbtt3m6kg7BS7AgG5aj8z7ddmmN" },
  { cryptoId: 38032, platform: "TON", address: "EQBUI51pVO7H7Za26FMx35rvYe2387S3V99qAM8TbxluKz5T" },
  { cryptoId: 38032, platform: "TON", address: "EQ-second" },
];

describe("buildAddressIndex", () => {
  it("finds an EVM wrapper regardless of address case", () => {
    const index = buildAddressIndex(entries, CHAINS);
    assert.deepEqual(lookup(index, "ethereum", "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913"), [40131]);
    assert.deepEqual(lookup(index, "ethereum", "0xB7E2E3EF9F5C6B72A162FFC76382E4477A44D913"), [40131]);
  });

  it("keeps Solana addresses case-sensitive", () => {
    const index = buildAddressIndex(entries, CHAINS);
    assert.deepEqual(lookup(index, "solana", "Xsw2uU1i8tHjbgstUbtt3m6kg7BS7AgG5aj8z7ddmmN"), [40131]);
    assert.deepEqual(lookup(index, "solana", "xsw2uu1i8thjbgstubtt3m6kg7bs7agg5aj8z7ddmmn"), []);
  });

  it("indexes the same address separately on each chain", () => {
    const index = buildAddressIndex(entries, CHAINS);
    assert.deepEqual(lookup(index, "ink", "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913"), [40131]);
    assert.deepEqual(contractsOn(index, "ink"), ["0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913"]);
  });

  it("keeps every wrapper that claims the same contract on one chain", () => {
    const index = buildAddressIndex([...entries, { cryptoId: 99, platform: "Ethereum", address: "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913" }], CHAINS);
    assert.deepEqual(lookup(index, "ethereum", "0xb7e2e3ef9f5c6b72a162ffc76382e4477a44d913"), [40131, 99]);
  });

  it("counts entries on chains it cannot read instead of dropping them silently", () => {
    const index = buildAddressIndex(entries, CHAINS);
    assert.equal(index.unsupported.get("TON"), 2);
  });

  it("leaves out a malformed address and counts it per chain instead of failing the chain later", () => {
    const index = buildAddressIndex([...entries, { cryptoId: 5, platform: "Ethereum", address: "0x123" }, { cryptoId: 6, platform: "Solana", address: "0x0000000000000000000000000000000000000001" }], CHAINS);
    assert.equal(contractsOn(index, "ethereum").length, 1);
    assert.equal(index.invalid.get("ethereum"), 1);
    assert.equal(index.invalid.get("solana"), 1);
  });

  it("returns nothing for a chain it does not know", () => {
    const index = buildAddressIndex(entries, CHAINS);
    assert.deepEqual(contractsOn(index, "base"), []);
    assert.deepEqual(lookup(index, "base", "0x0"), []);
  });
});
