import type { Chain } from "./types.ts";

export const CHAINS: readonly Chain[] = [
  { key: "ethereum", name: "Ethereum", kind: "evm", cmcPlatform: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com", chainId: 1 },
  { key: "bnb", name: "BNB Chain", kind: "evm", cmcPlatform: "BNB Smart Chain (BEP20)", rpc: "https://bsc-rpc.publicnode.com", chainId: 56 },
  { key: "arbitrum", name: "Arbitrum", kind: "evm", cmcPlatform: "Arbitrum", rpc: "https://arbitrum-one-rpc.publicnode.com", chainId: 42161 },
  { key: "base", name: "Base", kind: "evm", cmcPlatform: "Base", rpc: "https://base-rpc.publicnode.com", chainId: 8453 },
  { key: "optimism", name: "Optimism", kind: "evm", cmcPlatform: "Optimism", rpc: "https://optimism-rpc.publicnode.com", chainId: 10 },
  { key: "xlayer", name: "X Layer", kind: "evm", cmcPlatform: "X Layer", rpc: "https://rpc.xlayer.tech", chainId: 196 },
  { key: "ink", name: "Ink", kind: "evm", cmcPlatform: "Ink", rpc: "https://rpc-gel.inkonchain.com", chainId: 57073 },
  { key: "robinhood", name: "Robinhood Chain", kind: "evm", cmcPlatform: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", chainId: 4663 },
  { key: "hyperevm", name: "HyperEVM", kind: "evm", cmcPlatform: "HyperEVM", rpc: "https://rpc.hyperliquid.xyz/evm", chainId: 999 },
  { key: "mantle", name: "Mantle", kind: "evm", cmcPlatform: "Mantle", rpc: "https://rpc.mantle.xyz", chainId: 5000 },
  { key: "monad", name: "Monad", kind: "evm", cmcPlatform: "Monad", rpc: "https://rpc.monad.xyz", chainId: 143 },
  { key: "polygon", name: "Polygon", kind: "evm", cmcPlatform: "Polygon", rpc: "https://polygon-bor-rpc.publicnode.com", chainId: 137 },
  { key: "avalanche", name: "Avalanche", kind: "evm", cmcPlatform: "Avalanche C-Chain", rpc: "https://avalanche-c-chain-rpc.publicnode.com", chainId: 43114 },
  { key: "solana", name: "Solana", kind: "solana", cmcPlatform: "Solana", rpc: "https://api.mainnet-beta.solana.com", chainId: null },
];
