import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandler } from "../src/app/http.ts";
import { createRateLimiter } from "../src/app/rate-limit.ts";
import type { CheckResult, Query, Service } from "../src/app/service.ts";

const webDir = mkdtempSync(join(tmpdir(), "kyrionym-web-"));
writeFileSync(join(webDir, "index.html"), '<!doctype html><title>Kyrionym</title><link rel="stylesheet" href="/app.css"><script src="/app.js" defer></script>');
writeFileSync(join(webDir, "app.css"), "body{}");
writeFileSync(join(webDir, "app.js"), "console.info(1)");
mkdirSync(join(webDir, "fonts"));
writeFileSync(join(webDir, "fonts", "mono.woff2"), "font");

const symbolResult: CheckResult = { kind: "symbol", asOf: "2026-11-23T00:00:00.000Z", stale: false, query: "GOLD", historyDays: 30, assets: [] };

function startServer(service: Service, options: { limit?: number; walletLimit?: number; trustProxy?: boolean } = {}): Promise<{ server: Server; base: string }> {
  const handler = createHandler({
    service,
    limiter: createRateLimiter({ limit: options.limit ?? 100, windowMs: 60_000, now: Date.now }),
    walletLimiter: createRateLimiter({ limit: options.walletLimit ?? 100, windowMs: 60_000, now: Date.now }),
    trustProxy: options.trustProxy ?? false,
    webDir,
  });
  const server = createServer(handler);
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })));
}

describe("http handler", () => {
  const seen: Query[] = [];
  const service: Service = {
    warm: async () => undefined,
    issuers: async () => ({ asOf: "2026-11-23T00:00:00.000Z", issuers: [] }),
    summary: async () => ({ asOf: "2026-11-23T00:00:00.000Z", assets: 915, wrappers: 1814, withHistory: 751, historyDays: 30, evmChains: 13, solana: true, verdicts: {} }),
    series: async (ids) => ({ asOf: "2026-11-23T00:00:00.000Z", historyDays: 30, series: Object.fromEntries(ids.map((id) => [String(id), []])) }),
    issuer: async (id) => (id === "abc123" ? { issuerId: "abc123", name: "VNX", website: null, numTokens: 1, wrappersPriced: 1, flagged: 0, verdicts: {}, tokens: [] } : null),
    check: async (q) => {
      seen.push(q);
      return symbolResult;
    },
  };
  let server: Server;
  let base: string;

  before(async () => ({ server, base } = await startServer(service)));
  after(() => server.close());

  it("answers a check with a JSON envelope", async () => {
    const res = await fetch(`${base}/api/check?q=gold`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(await res.json(), { ok: true, data: symbolResult });
    assert.deepEqual(seen.at(-1), { kind: "symbol", symbol: "GOLD" });
  });

  it("refuses input that is neither an address nor a symbol", async () => {
    const res = await fetch(`${base}/api/check?q=${encodeURIComponent("<script>")}`);
    assert.equal(res.status, 400);
    const body = (await res.json()) as { ok: boolean; error: string };
    assert.equal(body.ok, false);
    assert.match(body.error, /address or a symbol/);
  });

  it("refuses a missing query", async () => {
    assert.equal((await fetch(`${base}/api/check`)).status, 400);
  });

  it("answers the issuer scorecard and one issuer", async () => {
    assert.deepEqual(await (await fetch(`${base}/api/issuers`)).json(), { ok: true, data: { asOf: "2026-11-23T00:00:00.000Z", issuers: [] } });
    const one = await fetch(`${base}/api/issuers/abc123`);
    assert.equal(one.status, 200);
    assert.equal(((await one.json()) as { data: { name: string } }).data.name, "VNX");
  });

  it("answers 404 for an unknown or malformed issuer id", async () => {
    assert.equal((await fetch(`${base}/api/issuers/ffff00`)).status, 404);
    assert.equal((await fetch(`${base}/api/issuers/${encodeURIComponent("../x")}`)).status, 404);
  });

  it("serves the summary and validated series", async () => {
    assert.equal(((await (await fetch(`${base}/api/summary`)).json()) as { data: { assets: number } }).data.assets, 915);
    const ok = await fetch(`${base}/api/series?ids=38032,40131`);
    assert.deepEqual(Object.keys(((await ok.json()) as { data: { series: object } }).data.series), ["38032", "40131"]);
    assert.equal((await fetch(`${base}/api/series?ids=abc`)).status, 400);
    assert.equal((await fetch(`${base}/api/series`)).status, 400);
    const many = Array.from({ length: 25 }, (_, i) => i + 1).join(",");
    assert.equal((await fetch(`${base}/api/series?ids=${many}`)).status, 400);
  });

  it("serves the page and its files with the right types", async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(await page.text(), /Kyrionym/);
    assert.match((await fetch(`${base}/app.js`)).headers.get("content-type") ?? "", /javascript/);
    assert.equal((await fetch(`${base}/fonts/mono.woff2`)).headers.get("content-type"), "font/woff2");
  });

  it("versions the page's own scripts and styles by content so a CDN cannot serve an old copy", async () => {
    const html = await (await fetch(`${base}/`)).text();
    const js = /src="\/app\.js\?v=([0-9a-f]{12})"/.exec(html);
    const css = /href="\/app\.css\?v=([0-9a-f]{12})"/.exec(html);
    assert.ok(js && css, html);
    writeFileSync(join(webDir, "app.js"), "console.info(2)");
    const again = await (await fetch(`${base}/`)).text();
    assert.notEqual(/src="\/app\.js\?v=([0-9a-f]{12})"/.exec(again)?.[1], js[1]);
    assert.equal((await fetch(`${base}/app.js?v=${js[1]}`)).status, 200);
  });

  it("refuses paths outside the web folder and unknown files", async () => {
    const { request } = await import("node:http");
    const port = new URL(base).port;
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/../package.json", method: "GET" }, (res) => resolve(res.statusCode ?? 0));
      req.on("error", reject);
      req.end();
    });
    assert.equal(status, 404);
    assert.equal((await fetch(`${base}/${encodeURIComponent("../package.json")}`)).status, 404);
    assert.equal((await fetch(`${base}/missing.js`)).status, 404);
    assert.equal((await fetch(`${base}/index.html.bak`)).status, 404);
  });

  it("answers health", async () => {
    const res = await fetch(`${base}/api/health`);
    assert.deepEqual(await res.json(), { ok: true, data: { status: "up" } });
  });

  it("answers a malformed request target with 400 and stays up", async () => {
    const { request } = await import("node:http");
    const port = new URL(base).port;
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "//[", method: "GET" }, (res) => resolve(res.statusCode ?? 0));
      req.on("error", reject);
      req.end();
    });
    assert.equal(status, 400);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
  });

  it("refuses other methods and unknown paths", async () => {
    assert.equal((await fetch(`${base}/api/check?q=gold`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
  });
});

describe("http handler failures and limits", () => {
  it("hides internal errors behind a generic message", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, summary: async () => { throw new Error("unused"); }, series: async () => { throw new Error("unused"); }, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => Promise.reject(new Error("secret internal detail")) });
    try {
      const res = await fetch(`${base}/api/check?q=gold`);
      assert.equal(res.status, 502);
      const text = await res.text();
      assert.doesNotMatch(text, /secret/);
    } finally {
      server.close();
    }
  });

  it("limits requests per client", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, summary: async () => { throw new Error("unused"); }, series: async () => { throw new Error("unused"); }, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 2 });
    try {
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await fetch(`${base}/api/check?q=gold`)).status);
      assert.deepEqual(codes, [200, 200, 429]);
    } finally {
      server.close();
    }
  });

  it("limits wallet checks on their own, without starving the rest of the page", async () => {
    const service: Service = { warm: async () => undefined, summary: async () => ({ asOf: "", assets: 0, wrappers: 0, withHistory: 0, historyDays: null, evmChains: 0, solana: false, verdicts: {} }), series: async () => ({ asOf: "", historyDays: 30, series: {} }), issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult };
    const { server, base } = await startServer(service, { limit: 100, walletLimit: 1 });
    try {
      const wallet = "0x1111111111111111111111111111111111111111";
      assert.equal((await fetch(`${base}/api/check?q=${wallet}`)).status, 200);
      assert.equal((await fetch(`${base}/api/check?q=${wallet}`)).status, 429);
      assert.equal((await fetch(`${base}/api/check?q=gold`)).status, 200);
      assert.equal((await fetch(`${base}/api/summary`)).status, 200);
    } finally {
      server.close();
    }
  });

  it("ignores X-Forwarded-For unless told to trust the proxy", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, summary: async () => { throw new Error("unused"); }, series: async () => { throw new Error("unused"); }, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1 });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1" } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2" } });
      assert.equal(res.status, 429);
    } finally {
      server.close();
    }
  });

  it("does not merge clients when the forwarded header ends with a comma", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, summary: async () => { throw new Error("unused"); }, series: async () => { throw new Error("unused"); }, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1, trustProxy: true });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1," } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2," } });
      assert.equal(res.status, 200);
    } finally {
      server.close();
    }
  });

  it("keys the limit on the forwarded client when the proxy is trusted", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, summary: async () => { throw new Error("unused"); }, series: async () => { throw new Error("unused"); }, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1, trustProxy: true });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1" } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2" } });
      assert.equal(res.status, 200);
    } finally {
      server.close();
    }
  });
});
