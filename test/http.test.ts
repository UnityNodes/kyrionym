import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHandler } from "../src/app/http.ts";
import { createRateLimiter } from "../src/app/rate-limit.ts";
import type { CheckResult, Query, Service } from "../src/app/service.ts";

const symbolResult: CheckResult = { kind: "symbol", asOf: "2026-11-23T00:00:00.000Z", stale: false, query: "GOLD", historyDays: 30, assets: [] };

function startServer(service: Service, options: { limit?: number; trustProxy?: boolean } = {}): Promise<{ server: Server; base: string }> {
  const handler = createHandler({ service, limiter: createRateLimiter({ limit: options.limit ?? 100, windowMs: 60_000, now: Date.now }), trustProxy: options.trustProxy ?? false });
  const server = createServer(handler);
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })));
}

describe("http handler", () => {
  const seen: Query[] = [];
  const service: Service = {
    warm: async () => undefined,
    issuers: async () => ({ asOf: "2026-11-23T00:00:00.000Z", issuers: [] }),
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
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });
});

describe("http handler failures and limits", () => {
  it("hides internal errors behind a generic message", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => Promise.reject(new Error("secret internal detail")) });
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
    const { server, base } = await startServer({ warm: async () => undefined, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 2 });
    try {
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await fetch(`${base}/api/check?q=gold`)).status);
      assert.deepEqual(codes, [200, 200, 429]);
    } finally {
      server.close();
    }
  });

  it("ignores X-Forwarded-For unless told to trust the proxy", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1 });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1" } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2" } });
      assert.equal(res.status, 429);
    } finally {
      server.close();
    }
  });

  it("does not merge clients when the forwarded header ends with a comma", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1, trustProxy: true });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1," } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2," } });
      assert.equal(res.status, 200);
    } finally {
      server.close();
    }
  });

  it("keys the limit on the forwarded client when the proxy is trusted", async () => {
    const { server, base } = await startServer({ warm: async () => undefined, issuers: async () => ({ asOf: "", issuers: [] }), issuer: async () => null, check: async () => symbolResult }, { limit: 1, trustProxy: true });
    try {
      await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "1.1.1.1" } });
      const res = await fetch(`${base}/api/check?q=gold`, { headers: { "x-forwarded-for": "2.2.2.2" } });
      assert.equal(res.status, 200);
    } finally {
      server.close();
    }
  });
});
