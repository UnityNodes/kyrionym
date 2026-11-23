import type { Asset, Wrapper } from "../engine/types.ts";

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNumber(record: Json, key: string, where: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${where}: ${key} is not a number`);
  return value;
}

function numberOrNull(record: Json, key: string, where: string): number | null {
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${where}: ${key} is neither a number nor null`);
  return value;
}

function requireString(record: Json, key: string, where: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`${where}: ${key} is not a string`);
  return value;
}

function stringOrNull(record: Json, key: string, where: string): string | null {
  const value = record[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error(`${where}: ${key} is neither a string nor null`);
  return value.length > 0 ? value : null;
}

export function assertCmcOk(body: unknown): Json {
  if (!isRecord(body) || !isRecord(body.status)) throw new Error("CMC response has no status");
  const code = String(body.status.error_code ?? "");
  if (code !== "0") throw new Error(`CMC error ${code}: ${String(body.status.error_message ?? "")}`);
  return body;
}

function parseWrapper(raw: unknown, where: string): Wrapper {
  if (!isRecord(raw)) throw new Error(`${where}: token is not an object`);
  return {
    cryptoId: requireNumber(raw, "crypto_id", where),
    symbol: stringOrNull(raw, "symbol", where),
    name: stringOrNull(raw, "name", where),
    issuer: stringOrNull(raw, "issuer_name", where),
    issuerId: stringOrNull(raw, "issuer_id", where),
    price: numberOrNull(raw, "price", where),
    marketCap: numberOrNull(raw, "market_cap", where),
    volume24h: numberOrNull(raw, "volume_24h", where),
  };
}

function parseAsset(raw: unknown, index: number): Asset {
  const where = `rwa_assets[${index}]`;
  if (!isRecord(raw)) throw new Error(`${where} is not an object`);
  if (!Array.isArray(raw.tokens)) throw new Error(`${where}: tokens is not an array`);
  return {
    rwaId: requireNumber(raw, "rwa_id", where),
    symbol: requireString(raw, "symbol", where),
    name: requireString(raw, "name", where),
    assetType: requireString(raw, "asset_type", where),
    cmcAverage: numberOrNull(raw, "average_tokenized_price", where),
    wrappers: raw.tokens.map((t, i) => parseWrapper(t, `${where}.tokens[${i}]`)),
  };
}

export function parseQuotesLatest(body: unknown): readonly Asset[] {
  const ok = assertCmcOk(body);
  const data = ok.data;
  if (!isRecord(data) || !Array.isArray(data.rwa_assets)) throw new Error("CMC response has no data.rwa_assets");
  return data.rwa_assets.map(parseAsset);
}
