import { parseInfo } from "./info.ts";
import { assertCmcOk, parseQuotesLatest } from "./quotes.ts";
import { parseOhlcvHistory } from "./history.ts";
import { parseIssuerPage, parseIssuersList, parseRwaInfo, type Issuer, type IssuerPage, type Underlying } from "./meta.ts";
import type { Asset, DailyClose, PriceHistory } from "../engine/types.ts";
import type { ContractEntry } from "../wallet/types.ts";

const BASE_URL = "https://pro-api.coinmarketcap.com";
const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 250;
const QUOTE_BATCH = 250;
const INFO_BATCH = 100;
const HISTORY_BATCH = 100;
const INFO_RWA_BATCH = 100;
const MAX_ISSUER_PAGES = 20;
const INVALID_IDS = /Invalid value for 'id': '([\d,]+)'/;
const MAX_MAP_PAGES = 100;

export interface InfoResult {
  readonly entries: readonly ContractEntry[];
  readonly rejectedIds: readonly number[];
}

export interface CmcClient {
  readonly fetchTokenizedIds: () => Promise<readonly number[]>;
  readonly fetchQuotes: (rwaIds: readonly number[]) => Promise<readonly Asset[]>;
  readonly fetchInfo: (cryptoIds: readonly number[]) => Promise<InfoResult>;
  readonly fetchHistory: (cryptoIds: readonly number[], days: number) => Promise<PriceHistory>;
  readonly fetchRwaInfo: (rwaIds: readonly number[]) => Promise<ReadonlyMap<number, Underlying>>;
  readonly fetchIssuers: () => Promise<readonly Issuer[]>;
  readonly fetchIssuer: (issuerId: string) => Promise<IssuerPage>;
  readonly creditsUsed: () => number;
}

export interface CmcClientOptions {
  readonly apiKey: string | undefined;
  readonly fetchFn: typeof fetch;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function chunk<T>(items: readonly T[], size: number): readonly (readonly T[])[] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));
}

function parseJson(text: string, where: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${where}: response is not JSON: ${text.slice(0, 80)}`);
  }
}

function errorMessage(body: unknown): string {
  return isRecord(body) && isRecord(body.status) ? String(body.status.error_message ?? "") : "";
}

function parseMapPage(body: unknown): readonly { readonly rwaId: number; readonly hasTokens: boolean }[] {
  const ok = assertCmcOk(body);
  if (!isRecord(ok.data) || !Array.isArray(ok.data.rwa_assets)) throw new Error("CMC map response has no data.rwa_assets");
  return ok.data.rwa_assets.map((raw, i) => {
    if (!isRecord(raw) || typeof raw.rwa_id !== "number" || !Number.isInteger(raw.rwa_id)) throw new Error(`map rwa_assets[${i}]: rwa_id is not an integer`);
    return { rwaId: raw.rwa_id, hasTokens: raw.has_tokens === true };
  });
}

export function createCmcClient(options: CmcClientOptions): CmcClient {
  const { apiKey, fetchFn } = options;
  if (!apiKey) throw new Error("CMC_API_KEY is not set");
  let credits = 0;

  async function request(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(path, BASE_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetchFn(url, { headers: { "X-CMC_PRO_API_KEY": apiKey ?? "", Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    const body = parseJson(text, `${path} HTTP ${res.status}`);
    if (isRecord(body) && isRecord(body.status) && typeof body.status.credit_count === "number") credits += body.status.credit_count;
    return body;
  }

  async function mapPage(start: number, pagesLeft: number): Promise<readonly number[]> {
    if (pagesLeft === 0) throw new Error(`RWA map did not end within ${MAX_MAP_PAGES} pages`);
    const page = parseMapPage(await request("/v5/real-world-assets/map", { start: String(start), limit: String(PAGE_SIZE) }));
    const ids = page.filter((a) => a.hasTokens).map((a) => a.rwaId);
    return page.length < PAGE_SIZE ? ids : [...ids, ...(await mapPage(start + PAGE_SIZE, pagesLeft - 1))];
  }

  async function infoBatch(ids: readonly number[], rejected: readonly number[]): Promise<InfoResult> {
    if (ids.length === 0) return { entries: [], rejectedIds: rejected };
    const body = await request("/v2/cryptocurrency/info", { id: ids.join(",") });
    const invalid = INVALID_IDS.exec(errorMessage(body));
    if (invalid?.[1]) {
      const drop = invalid[1].split(",").map(Number);
      const remaining = ids.filter((id) => !drop.includes(id));
      if (remaining.length === ids.length) throw new Error(`CMC rejected ids not in the request: ${invalid[1]}`);
      return infoBatch(remaining, [...rejected, ...drop]);
    }
    return { entries: parseInfo(body), rejectedIds: rejected };
  }

  return {
    fetchTokenizedIds: () => mapPage(1, MAX_MAP_PAGES),
    fetchQuotes: async (rwaIds) => {
      const batches = await Promise.all(chunk(rwaIds, QUOTE_BATCH).map(async (ids) => parseQuotesLatest(await request("/v5/real-world-assets/quotes/latest", { rwa_id: ids.join(",") }))));
      return batches.flat();
    },
    fetchInfo: async (cryptoIds) => {
      const results: InfoResult[] = [];
      for (const ids of chunk(cryptoIds, INFO_BATCH)) results.push(await infoBatch(ids, []));
      return { entries: results.flatMap((r) => r.entries), rejectedIds: results.flatMap((r) => r.rejectedIds) };
    },
    fetchHistory: async (cryptoIds, days) => {
      const merged = new Map<number, readonly DailyClose[]>();
      for (const ids of chunk(cryptoIds, HISTORY_BATCH)) {
        const part = parseOhlcvHistory(await request("/v2/cryptocurrency/ohlcv/historical", { id: ids.join(","), count: String(days) }));
        for (const [id, closes] of part) merged.set(id, closes);
      }
      return merged;
    },
    fetchRwaInfo: async (rwaIds) => {
      const merged = new Map<number, Underlying>();
      for (const ids of chunk(rwaIds, INFO_RWA_BATCH)) {
        for (const [id, u] of parseRwaInfo(await request("/v5/real-world-assets/info", { rwa_id: ids.join(",") }))) merged.set(id, u);
      }
      return merged;
    },
    fetchIssuers: async () => {
      const all: Issuer[] = [];
      for (let page = 0, start = 1; page < MAX_ISSUER_PAGES; page++, start += PAGE_SIZE) {
        const { issuers, hasMore } = parseIssuersList(await request("/v5/real-world-assets/issuers/list", { start: String(start), limit: String(PAGE_SIZE) }));
        all.push(...issuers);
        if (!hasMore || issuers.length === 0) return all;
      }
      throw new Error(`issuers list did not end within ${MAX_ISSUER_PAGES} pages`);
    },
    fetchIssuer: async (issuerId) => {
      const pages: IssuerPage[] = [];
      for (let page = 0, start = 1; page < MAX_ISSUER_PAGES; page++, start += PAGE_SIZE) {
        const p = parseIssuerPage(await request("/v5/real-world-assets/issuers", { issuer_id: issuerId, start: String(start), limit: String(PAGE_SIZE) }));
        pages.push(p);
        if (!p.hasMore || p.tokens.length === 0) {
          const first = pages[0] ?? p;
          return { ...first, tokens: pages.flatMap((x) => x.tokens), hasMore: false };
        }
      }
      throw new Error(`issuer ${issuerId} did not end within ${MAX_ISSUER_PAGES} pages`);
    },
    creditsUsed: () => credits,
  };
}
