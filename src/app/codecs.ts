import type { SnapshotCodec } from "./snapshot.ts";
import type { Asset, DailyClose, PriceHistory, Wrapper } from "../engine/types.ts";

type Raw = Record<string, unknown>;

function isRecord(raw: unknown): raw is Raw {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function numOrNull(v: unknown): v is number | null {
  return v === null || isNum(v);
}

function strOrNull(v: unknown): v is string | null {
  return v === null || typeof v === "string";
}

function isWrapper(raw: unknown): raw is Wrapper {
  return isRecord(raw)
    && isNum(raw.cryptoId)
    && strOrNull(raw.symbol)
    && strOrNull(raw.name)
    && strOrNull(raw.issuer)
    && strOrNull(raw.issuerId)
    && numOrNull(raw.price)
    && numOrNull(raw.marketCap)
    && numOrNull(raw.volume24h);
}

function isAsset(raw: unknown): raw is Asset {
  return isRecord(raw)
    && isNum(raw.rwaId)
    && typeof raw.symbol === "string"
    && typeof raw.name === "string"
    && typeof raw.assetType === "string"
    && numOrNull(raw.cmcAverage)
    && Array.isArray(raw.wrappers)
    && raw.wrappers.every(isWrapper);
}

function isClose(raw: unknown): raw is DailyClose {
  return isRecord(raw) && typeof raw.day === "string" && isNum(raw.close);
}

function isHistoryEntry(raw: unknown): raw is [number, DailyClose[]] {
  return Array.isArray(raw) && raw.length === 2 && isNum(raw[0]) && Array.isArray(raw[1]) && raw[1].every(isClose);
}

export const quotesCodec: SnapshotCodec<readonly Asset[]> = {
  encode: (assets) => assets,
  decode: (raw) => (Array.isArray(raw) && raw.length > 0 && raw.every(isAsset) ? raw : null),
};

export const historyCodec: SnapshotCodec<PriceHistory> = {
  encode: (history) => [...history.entries()],
  decode: (raw) => (Array.isArray(raw) && raw.every(isHistoryEntry) ? new Map(raw) : null),
};
