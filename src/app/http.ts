import type { IncomingMessage, ServerResponse } from "node:http";
import type { RateLimiter } from "./rate-limit.ts";
import { serveStatic } from "./static.ts";
import { parseQuery, type Service } from "./service.ts";

const ISSUER_ID = /^[0-9a-f]{6,64}$/;
const MAX_SERIES_IDS = 20;
const API_ROUTES = ["/api/check", "/api/health", "/api/issuers", "/api/summary", "/api/series"];

export interface HandlerOptions {
  readonly service: Service;
  readonly limiter: RateLimiter;
  readonly walletLimiter: RateLimiter;
  readonly trustProxy: boolean;
  readonly webDir?: string;
}

function parseIds(raw: string | null): readonly number[] | null {
  if (raw === null || !/^\d{1,9}(,\d{1,9})*$/.test(raw)) return null;
  const ids = [...new Set(raw.split(",").map(Number))];
  return ids.length > 0 && ids.length <= MAX_SERIES_IDS ? ids : null;
}

const UPSTREAM_ERROR = "Market or chain data is unavailable right now. Try again in a minute.";

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function clientKey(req: IncomingMessage, trustProxy: boolean): string {
  const forwarded = req.headers["x-forwarded-for"];
  const hops = typeof forwarded === "string" ? forwarded.split(",").map((h) => h.trim()).filter((h) => h.length > 0) : [];
  const last = hops.at(-1);
  return trustProxy && last ? last : (req.socket.remoteAddress ?? "unknown");
}

function logError(error: unknown): void {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${new Date().toISOString()} check failed: ${detail}\n`);
}

export function createHandler(options: HandlerOptions): (req: IncomingMessage, res: ServerResponse) => void {
  const { service, limiter, walletLimiter, trustProxy, webDir } = options;

  async function check(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const client = clientKey(req, trustProxy);
    if (!limiter.allow(client)) return send(res, 429, { ok: false, error: "Too many checks. Wait a minute and try again." });
    const query = parseQuery(url.searchParams.get("q") ?? "");
    if (query?.kind === "wallet" && !walletLimiter.allow(client)) return send(res, 429, { ok: false, error: "Too many wallet checks. Wait a minute and try again." });
    if (query === null) return send(res, 400, { ok: false, error: "Enter a wallet address or a symbol such as GOLD or NFLXon." });
    try {
      send(res, 200, { ok: true, data: await service.check(query) });
    } catch (error) {
      logError(error);
      send(res, 502, { ok: false, error: UPSTREAM_ERROR });
    }
  }

  async function answer(res: ServerResponse, load: () => Promise<unknown>): Promise<void> {
    try {
      const data = await load();
      if (data === null) return send(res, 404, { ok: false, error: "Not found" });
      send(res, 200, { ok: true, data });
    } catch (error) {
      logError(error);
      send(res, 502, { ok: false, error: UPSTREAM_ERROR });
    }
  }

  async function page(res: ServerResponse, pathname: string): Promise<void> {
    try {
      if (webDir && (await serveStatic(res, webDir, pathname))) return;
      send(res, 404, { ok: false, error: "Not found" });
    } catch (error) {
      logError(error);
      send(res, 500, { ok: false, error: "Could not read the page." });
    }
  }

  return (req, res) => {
    const url = URL.parse(req.url ?? "/", "http://localhost");
    if (url === null) return send(res, 400, { ok: false, error: "Bad request" });
    const issuerId = url.pathname.startsWith("/api/issuers/") ? url.pathname.slice("/api/issuers/".length) : null;
    const isApi = url.pathname.startsWith("/api/");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { ok: false, error: "Method not allowed" });
    if (!isApi) return void page(res, url.pathname);
    if (!API_ROUTES.includes(url.pathname) && issuerId === null) return send(res, 404, { ok: false, error: "Not found" });
    if (req.method !== "GET") return send(res, 405, { ok: false, error: "Method not allowed" });
    if (url.pathname === "/api/health") return send(res, 200, { ok: true, data: { status: "up" } });
    if (url.pathname === "/api/check") return void check(req, res, url);
    if (!limiter.allow(clientKey(req, trustProxy))) return send(res, 429, { ok: false, error: "Too many requests. Wait a minute and try again." });
    if (url.pathname === "/api/summary") return void answer(res, () => service.summary());
    if (url.pathname === "/api/series") {
      const ids = parseIds(url.searchParams.get("ids"));
      if (ids === null) return send(res, 400, { ok: false, error: `Pass ids as up to ${MAX_SERIES_IDS} comma separated CoinMarketCap ids.` });
      return void answer(res, () => service.series(ids));
    }
    if (issuerId === null) return void answer(res, () => service.issuers());
    if (!ISSUER_ID.test(issuerId)) return send(res, 404, { ok: false, error: "Not found" });
    void answer(res, () => service.issuer(issuerId));
  };
}
