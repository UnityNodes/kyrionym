import { detectOwnerKind } from "./addresses.ts";
import { contractsOn, type AddressIndex } from "./address-index.ts";
import type { Chain, ChainRead, ChainReader, WalletRead } from "./types.ts";

export { detectOwnerKind } from "./addresses.ts";

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readChain(chain: Chain, owner: string, index: AddressIndex, readerFor: (chain: Chain) => ChainReader): Promise<ChainRead> {
  return readerFor(chain)(owner, contractsOn(index, chain.key));
}

export async function readWallet(owner: string, index: AddressIndex, chains: readonly Chain[], readerFor: (chain: Chain) => ChainReader): Promise<WalletRead> {
  const kind = detectOwnerKind(owner);
  if (kind === null) throw new Error(`not an EVM or Solana address: ${owner}`);
  const sameKind = chains.filter((c) => c.kind === kind);
  const targets = sameKind.filter((c) => contractsOn(index, c.key).length > 0);
  const results = await Promise.allSettled(targets.map((c) => readChain(c, owner, index, readerFor)));
  const read = results.flatMap((r, i) => (r.status === "fulfilled" && targets[i] ? [{ chain: targets[i], value: r.value }] : []));
  return {
    owner,
    kind,
    chainsRead: read.map((r) => r.chain.key),
    skipped: sameKind.filter((c) => !targets.includes(c)).map((c) => c.key),
    holdings: read.flatMap((r) => r.value.holdings),
    unread: results.flatMap((r, i) => (r.status === "rejected" ? [{ chainKey: targets[i]?.key ?? "unknown", reason: reason(r.reason) }] : [])),
    failedContracts: read.flatMap((r) => r.value.failedContracts.map((contract) => ({ chainKey: r.chain.key, contract }))),
  };
}
