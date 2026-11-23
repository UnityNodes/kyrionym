import { assertCmcOk } from "./quotes.ts";
import type { DailyClose, PriceHistory } from "../engine/types.ts";

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseQuote(raw: unknown, where: string): DailyClose | null {
  if (!isRecord(raw) || typeof raw.time_open !== "string") throw new Error(`${where}: time_open is not a string`);
  const usd = isRecord(raw.quote) && isRecord(raw.quote.USD) ? raw.quote.USD : null;
  if (usd === null) throw new Error(`${where}: quote.USD is missing`);
  const close = usd.close;
  if (close === null) return null;
  if (typeof close !== "number" || !Number.isFinite(close)) throw new Error(`${where}: close is neither a number nor null`);
  return { day: raw.time_open.slice(0, 10), close };
}

function parseCoin(raw: unknown, where: string): readonly [number, readonly DailyClose[]] {
  if (!isRecord(raw) || typeof raw.id !== "number" || !Array.isArray(raw.quotes)) throw new Error(`${where}: not an OHLCV series`);
  return [raw.id, raw.quotes.flatMap((q, i) => parseQuote(q, `${where}.quotes[${i}]`) ?? [])];
}

export function parseOhlcvHistory(body: unknown): PriceHistory {
  const ok = assertCmcOk(body);
  const data = ok.data;
  if (!isRecord(data)) throw new Error("CMC OHLCV response has no data");
  const coins = "quotes" in data ? [parseCoin(data, "data")] : Object.entries(data).map(([k, v]) => parseCoin(v, `data.${k}`));
  return new Map(coins.filter(([, closes]) => closes.length > 0));
}
