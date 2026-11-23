import { createPublicClient, defineChain, erc20Abi, formatUnits, http } from "viem";
import { lookup, type AddressIndex } from "./address-index.ts";
import type { Chain, ChainReader, Holding } from "./types.ts";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const RPC_TIMEOUT_MS = 20_000;
const MULTICALL_BATCH_BYTES = 8_192;

type Hex = `0x${string}`;

export interface BalanceSource {
  readonly balances: (owner: string, tokens: readonly string[]) => Promise<readonly (bigint | null)[]>;
  readonly decimals: (tokens: readonly string[]) => Promise<readonly (number | null)[]>;
}

export function toHoldings(
  chainKey: string,
  contracts: readonly string[],
  balances: readonly (bigint | null)[],
  decimals: readonly (number | null)[],
  index: AddressIndex,
): readonly Holding[] {
  return contracts.flatMap((contract, i) => {
    const balance = balances[i] ?? null;
    if (balance === null || balance === 0n) return [];
    const places = decimals[i] ?? null;
    if (places === null) throw new Error(`${chainKey}: could not read decimals of ${contract}`);
    return [{ chainKey, contract, cryptoIds: lookup(index, chainKey, contract), amount: Number(formatUnits(balance, places)) }];
  });
}

export function createEvmChainReader(chain: Chain, index: AddressIndex, source: BalanceSource): ChainReader {
  return async (owner, contracts) => {
    const balances = await source.balances(owner, contracts);
    if (balances.length !== contracts.length) throw new Error(`${chain.key}: got ${balances.length} balances for ${contracts.length} contracts`);
    const failedContracts = contracts.filter((_, i) => balances[i] === null);
    if (contracts.length > 0 && failedContracts.length === contracts.length) throw new Error(`${chain.key}: every balanceOf call failed`);
    const held = contracts.flatMap((c, i) => {
      const b = balances[i];
      return b !== null && b !== undefined && b > 0n ? [{ contract: c, balance: b }] : [];
    });
    const decimals = await source.decimals(held.map((h) => h.contract));
    const holdings = toHoldings(chain.key, held.map((h) => h.contract), held.map((h) => h.balance), decimals, index);
    return { holdings, failedContracts };
  };
}

function asHex(address: string): Hex {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`not an EVM address: ${address}`);
  return address as Hex;
}

export function viemBalanceSource(chain: Chain): BalanceSource {
  if (chain.kind !== "evm" || chain.chainId === null) throw new Error(`${chain.key} is not an EVM chain`);
  const client = createPublicClient({
    chain: defineChain({
      id: chain.chainId,
      name: chain.name,
      nativeCurrency: { name: "Native", symbol: "NATIVE", decimals: 18 },
      rpcUrls: { default: { http: [chain.rpc] } },
      contracts: { multicall3: { address: MULTICALL3 } },
    }),
    transport: http(chain.rpc, { timeout: RPC_TIMEOUT_MS, retryCount: 1 }),
  });
  return {
    balances: async (owner, tokens) => {
      const account = asHex(owner);
      const results = await client.multicall({
        contracts: tokens.map((t) => ({ address: asHex(t), abi: erc20Abi, functionName: "balanceOf", args: [account] }) as const),
        allowFailure: true,
        batchSize: MULTICALL_BATCH_BYTES,
      });
      return results.map((r) => (r.status === "success" ? r.result : null));
    },
    decimals: async (tokens) => {
      if (tokens.length === 0) return [];
      const results = await client.multicall({
        contracts: tokens.map((t) => ({ address: asHex(t), abi: erc20Abi, functionName: "decimals" }) as const),
        allowFailure: true,
      });
      return results.map((r) => (r.status === "success" ? r.result : null));
    },
  };
}

export function createEvmReader(chain: Chain, index: AddressIndex): ChainReader {
  return createEvmChainReader(chain, index, viemBalanceSource(chain));
}
