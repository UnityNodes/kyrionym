import { isAddressOf } from "./addresses.ts";
import type { Chain, ChainKind, ContractEntry } from "./types.ts";

export interface AddressIndex {
  readonly kinds: ReadonlyMap<string, ChainKind>;
  readonly byChain: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>>;
  readonly unsupported: ReadonlyMap<string, number>;
  readonly invalid: ReadonlyMap<string, number>;
}

function normalize(kind: ChainKind, address: string): string {
  return kind === "evm" ? address.toLowerCase() : address;
}

function bump(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function buildAddressIndex(entries: readonly ContractEntry[], chains: readonly Chain[]): AddressIndex {
  const byPlatform = new Map(chains.map((c) => [c.cmcPlatform, c]));
  const byChain = new Map<string, Map<string, number[]>>(chains.map((c) => [c.key, new Map()]));
  const unsupported = new Map<string, number>();
  const invalid = new Map<string, number>();
  for (const entry of entries) {
    const chain = byPlatform.get(entry.platform);
    const contracts = chain ? byChain.get(chain.key) : undefined;
    if (!chain || !contracts) {
      bump(unsupported, entry.platform);
      continue;
    }
    if (!isAddressOf(chain.kind, entry.address)) {
      bump(invalid, chain.key);
      continue;
    }
    const address = normalize(chain.kind, entry.address);
    const ids = contracts.get(address) ?? [];
    if (!ids.includes(entry.cryptoId)) contracts.set(address, [...ids, entry.cryptoId]);
  }
  return { kinds: new Map(chains.map((c) => [c.key, c.kind])), byChain, unsupported, invalid };
}

export function contractsOn(index: AddressIndex, chainKey: string): readonly string[] {
  return [...(index.byChain.get(chainKey)?.keys() ?? [])];
}

export function lookup(index: AddressIndex, chainKey: string, address: string): readonly number[] {
  const kind = index.kinds.get(chainKey);
  if (!kind) return [];
  return index.byChain.get(chainKey)?.get(normalize(kind, address)) ?? [];
}
