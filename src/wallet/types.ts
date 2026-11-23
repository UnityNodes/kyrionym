export type ChainKind = "evm" | "solana";

export interface Chain {
  readonly key: string;
  readonly name: string;
  readonly kind: ChainKind;
  readonly cmcPlatform: string;
  readonly rpc: string;
  readonly chainId: number | null;
}

export interface ContractEntry {
  readonly cryptoId: number;
  readonly platform: string;
  readonly address: string;
}

export interface Holding {
  readonly chainKey: string;
  readonly contract: string;
  readonly cryptoIds: readonly number[];
  readonly amount: number;
  readonly rawAmount?: number;
}

export interface UnreadChain {
  readonly chainKey: string;
  readonly reason: string;
}

export interface FailedContract {
  readonly chainKey: string;
  readonly contract: string;
}

export interface WalletRead {
  readonly owner: string;
  readonly kind: ChainKind;
  readonly chainsRead: readonly string[];
  readonly skipped: readonly string[];
  readonly holdings: readonly Holding[];
  readonly unread: readonly UnreadChain[];
  readonly failedContracts: readonly FailedContract[];
}

export interface ChainRead {
  readonly holdings: readonly Holding[];
  readonly failedContracts: readonly string[];
}

export type ChainReader = (owner: string, contracts: readonly string[]) => Promise<ChainRead>;
