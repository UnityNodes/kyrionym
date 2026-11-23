import type { ChainKind } from "./types.ts";

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isAddressOf(kind: ChainKind, address: string): boolean {
  return kind === "evm" ? EVM_ADDRESS.test(address) : SOLANA_ADDRESS.test(address);
}

export function detectOwnerKind(owner: string): ChainKind | null {
  if (isAddressOf("evm", owner)) return "evm";
  if (isAddressOf("solana", owner)) return "solana";
  return null;
}
