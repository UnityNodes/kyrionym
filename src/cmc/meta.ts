import { assertCmcOk } from "./quotes.ts";

type Json = Record<string, unknown>;

export interface Underlying {
  readonly primaryExchange: string | null;
  readonly cik: string | null;
  readonly website: string | null;
  readonly founded: string | null;
}

export interface Issuer {
  readonly issuerId: string;
  readonly name: string;
  readonly website: string | null;
  readonly numTokens: number;
}

export interface IssuerToken {
  readonly cryptoId: number;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly rwaId: number | null;
}

export interface IssuerPage {
  readonly issuerId: string;
  readonly name: string;
  readonly website: string | null;
  readonly tokens: readonly IssuerToken[];
  readonly hasMore: boolean;
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function data(body: unknown, where: string): Json {
  const ok = assertCmcOk(body);
  if (!isRecord(ok.data)) throw new Error(`${where}: response has no data`);
  return ok.data;
}

export function parseRwaInfo(body: unknown): ReadonlyMap<number, Underlying> {
  const d = data(body, "RWA info");
  if (!Array.isArray(d.rwa_assets)) throw new Error("RWA info: data.rwa_assets is not an array");
  return new Map(
    d.rwa_assets.map((raw, i) => {
      if (!isRecord(raw) || typeof raw.rwa_id !== "number") throw new Error(`RWA info rwa_assets[${i}]: rwa_id is not a number`);
      const about = isRecord(raw.about) ? raw.about : {};
      return [raw.rwa_id, { primaryExchange: text(raw.primary_exchange), cik: text(raw.cik), website: text(raw.website) ?? text(about.website), founded: text(raw.founded) }] as const;
    }),
  );
}

export function parseIssuersList(body: unknown): { readonly issuers: readonly Issuer[]; readonly hasMore: boolean } {
  const d = data(body, "issuers list");
  if (!Array.isArray(d.issuers)) throw new Error("issuers list: data.issuers is not an array");
  const issuers = d.issuers.map((raw, i) => {
    if (!isRecord(raw) || typeof raw.issuer_id !== "string" || typeof raw.name !== "string") throw new Error(`issuers[${i}]: issuer_id or name missing`);
    return { issuerId: raw.issuer_id, name: raw.name, website: text(raw.website), numTokens: typeof raw.num_tokens === "number" ? raw.num_tokens : 0 };
  });
  return { issuers, hasMore: d.has_more === true };
}

export function parseIssuerPage(body: unknown): IssuerPage {
  const d = data(body, "issuer");
  if (typeof d.name !== "string" || typeof d.issuer_id !== "string" || !Array.isArray(d.tokens)) throw new Error("issuer: name, issuer_id or tokens missing");
  const tokens = d.tokens.map((raw, i) => {
    if (!isRecord(raw) || typeof raw.crypto_id !== "number") throw new Error(`issuer tokens[${i}]: crypto_id is not a number`);
    return { cryptoId: raw.crypto_id, symbol: text(raw.symbol), name: text(raw.name), rwaId: typeof raw.rwa_id === "number" ? raw.rwa_id : null };
  });
  return { issuerId: d.issuer_id, name: d.name, website: text(d.website), tokens, hasMore: d.has_more === true };
}
