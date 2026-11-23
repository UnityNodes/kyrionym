export interface Wrapper {
  readonly cryptoId: number;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly issuer: string | null;
  readonly issuerId: string | null;
  readonly price: number | null;
  readonly marketCap: number | null;
  readonly volume24h: number | null;
}

export interface Asset {
  readonly rwaId: number;
  readonly symbol: string;
  readonly name: string;
  readonly assetType: string;
  readonly cmcAverage: number | null;
  readonly wrappers: readonly Wrapper[];
}

export type UnitMatch =
  | { readonly kind: "named"; readonly factor: number; readonly label: string }
  | { readonly kind: "share_ratio"; readonly factor: number; readonly label: string };

export type ConsensusBasis = "agreement" | "only_traded";

export interface Consensus {
  readonly price: number;
  readonly agreeing: number;
  readonly priced: number;
  readonly basis: ConsensusBasis;
}

export interface DailyClose {
  readonly day: string;
  readonly close: number;
}

export type PriceHistory = ReadonlyMap<number, readonly DailyClose[]>;

export interface RatioHistory {
  readonly days: number;
  readonly offDays: number;
  readonly ownJumps: number;
  readonly min: number;
  readonly max: number;
  readonly median: number;
  readonly peerCryptoId: number;
  readonly peerSymbol: string | null;
  readonly peerIssuer: string | null;
  readonly peerTraded: boolean;
  readonly weekend: WeekendSplit | null;
}

export interface WeekendSplit {
  readonly weekday: number;
  readonly weekend: number;
}

export type ComparedVerdict = "SAME_UNIT" | "THIN" | "STALE" | "DIVERGENT" | "UNRELIABLE_PRICE";
export type UncomparedVerdict = "NO_PEERS" | "NO_PRICE" | "NO_CONSENSUS";
export type Verdict = "DIFFERENT_UNIT" | ComparedVerdict | UncomparedVerdict;

interface VerdictBase {
  readonly wrapper: Wrapper;
  readonly evidence: string;
  readonly history: RatioHistory | null;
}

export type WrapperVerdict =
  | (VerdictBase & { readonly verdict: "DIFFERENT_UNIT"; readonly ratio: number; readonly unit: UnitMatch })
  | (VerdictBase & { readonly verdict: ComparedVerdict; readonly ratio: number; readonly unit: null })
  | (VerdictBase & { readonly verdict: UncomparedVerdict; readonly ratio: null; readonly unit: null });

export interface CmcAverageCheck {
  readonly value: number | null;
  readonly ratio: number | null;
  readonly misleading: boolean;
}

export interface AssetReport {
  readonly asset: Asset;
  readonly consensus: Consensus | null;
  readonly cmcAverage: CmcAverageCheck;
  readonly wrappers: readonly WrapperVerdict[];
}
