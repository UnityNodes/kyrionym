import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createCmcClient } from "../src/cmc/client.ts";

interface Call {
  readonly url: URL;
  readonly key: string | null;
}

function fakeFetch(handler: (url: URL) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push({ url, key: headers.get("X-CMC_PRO_API_KEY") });
    const { status, body } = handler(url);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { calls, fetchFn };
}

function infoBody(ids: readonly string[]) {
  return {
    status: { error_code: 0, credit_count: 1 },
    data: Object.fromEntries(ids.map((id) => [id, { id: Number(id), contract_address: [{ contract_address: `0x${id}`, platform: { name: "Ethereum" } }] }])),
  };
}

describe("createCmcClient", () => {
  it("refuses to start without an API key", () => {
    assert.throws(() => createCmcClient({ apiKey: "", fetchFn: fetch }), /CMC_API_KEY/);
  });

  it("sends the key in the header", async () => {
    const { calls, fetchFn } = fakeFetch((url) => ({ status: 200, body: infoBody(url.searchParams.get("id")?.split(",") ?? []) }));
    await createCmcClient({ apiKey: "k", fetchFn }).fetchInfo([1]);
    assert.equal(calls[0]?.key, "k");
  });

  it("drops ids CMC rejects as invalid and retries the rest of the batch", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const ids = url.searchParams.get("id")?.split(",") ?? [];
      return ids.includes("3")
        ? { status: 400, body: { status: { error_code: 400, error_message: "Invalid value for 'id': '3'", credit_count: 0 } } }
        : { status: 200, body: infoBody(ids) };
    });
    const result = await createCmcClient({ apiKey: "k", fetchFn }).fetchInfo([1, 2, 3]);
    assert.deepEqual(result.rejectedIds, [3]);
    assert.deepEqual(result.entries.map((e) => e.cryptoId).sort(), [1, 2]);
    assert.equal(calls.length, 2);
  });

  it("throws on any other error instead of returning an empty index", async () => {
    const { fetchFn } = fakeFetch(() => ({ status: 429, body: { status: { error_code: 1008, error_message: "rate limit" } } }));
    await assert.rejects(createCmcClient({ apiKey: "k", fetchFn }).fetchInfo([1]), /1008/);
  });

  it("asks for info in batches of at most 100 ids", async () => {
    const { calls, fetchFn } = fakeFetch((url) => ({ status: 200, body: infoBody(url.searchParams.get("id")?.split(",") ?? []) }));
    const ids = Array.from({ length: 250 }, (_, i) => i + 1);
    const result = await createCmcClient({ apiKey: "k", fetchFn }).fetchInfo(ids);
    assert.deepEqual(calls.map((c) => c.url.searchParams.get("id")?.split(",").length), [100, 100, 50]);
    assert.equal(result.entries.length, 250);
  });

  it("asks for quotes in batches of at most 250 ids and keeps every asset", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const ids = url.searchParams.get("rwa_id")?.split(",") ?? [];
      const assets = ids.map((id) => ({ rwa_id: Number(id), symbol: `S${id}`, name: `N${id}`, asset_type: "stock", average_tokenized_price: null, tokens: [] }));
      return { status: 200, body: { status: { error_code: "0" }, data: { rwa_assets: assets } } };
    });
    const ids = Array.from({ length: 300 }, (_, i) => i + 1);
    const assets = await createCmcClient({ apiKey: "k", fetchFn }).fetchQuotes(ids);
    assert.equal(assets.length, 300);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url.pathname, "/v5/real-world-assets/quotes/latest");
  });

  it("walks the RWA map until a short page and keeps only assets with tokens", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const start = Number(url.searchParams.get("start"));
      const size = start === 1 ? 250 : 3;
      const assets = Array.from({ length: size }, (_, i) => ({ rwa_id: start + i, has_tokens: (start + i) % 2 === 0 }));
      return { status: 200, body: { status: { error_code: "0" }, data: { rwa_assets: assets } } };
    });
    const ids = await createCmcClient({ apiKey: "k", fetchFn }).fetchTokenizedIds();
    assert.equal(calls.length, 2);
    assert.equal(ids.length, 126);
    assert.ok(ids.every((id) => id % 2 === 0));
  });

  it("keeps walking the map after a full page and stops on an empty one", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const start = Number(url.searchParams.get("start"));
      const assets = start === 1 ? Array.from({ length: 250 }, (_, i) => ({ rwa_id: i + 1, has_tokens: true })) : [];
      return { status: 200, body: { status: { error_code: "0" }, data: { rwa_assets: assets } } };
    });
    const ids = await createCmcClient({ apiKey: "k", fetchFn }).fetchTokenizedIds();
    assert.equal(ids.length, 250);
    assert.equal(calls.length, 2);
  });

  it("throws when the map never ends, instead of looping forever", async () => {
    const { fetchFn } = fakeFetch((url) => {
      const start = Number(url.searchParams.get("start"));
      const assets = Array.from({ length: 250 }, (_, i) => ({ rwa_id: start + i, has_tokens: false }));
      return { status: 200, body: { status: { error_code: "0" }, data: { rwa_assets: assets } } };
    });
    await assert.rejects(createCmcClient({ apiKey: "k", fetchFn }).fetchTokenizedIds(), /pages/);
  });

  it("throws when CMC rejects ids it was not sent", async () => {
    const { fetchFn } = fakeFetch(() => ({ status: 400, body: { status: { error_code: 400, error_message: "Invalid value for 'id': '999'" } } }));
    await assert.rejects(createCmcClient({ apiKey: "k", fetchFn }).fetchInfo([1]), /not in the request/);
  });

  it("asks history in batches of 100 ids and merges the series", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const ids = url.searchParams.get("id")?.split(",") ?? [];
      const data = Object.fromEntries(ids.map((id) => [id, { id: Number(id), quotes: [{ time_open: "2026-11-20T00:00:00.000Z", quote: { USD: { close: Number(id) } } }] }]));
      return { status: 200, body: { status: { error_code: 0 }, data } };
    });
    const history = await createCmcClient({ apiKey: "k", fetchFn }).fetchHistory(Array.from({ length: 150 }, (_, i) => i + 1), 30);
    assert.equal(history.size, 150);
    assert.deepEqual(history.get(150), [{ day: "2026-11-20", close: 150 }]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url.pathname, "/v2/cryptocurrency/ohlcv/historical");
    assert.equal(calls[0]?.url.searchParams.get("count"), "30");
  });

  it("asks RWA info for many assets in one call per 100", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const ids = url.searchParams.get("rwa_id")?.split(",") ?? [];
      const assets = ids.map((id) => ({ rwa_id: Number(id), primary_exchange: "Nasdaq", cik: null, website: null, founded: null }));
      return { status: 200, body: { status: { error_code: "0" }, data: { rwa_assets: assets } } };
    });
    const info = await createCmcClient({ apiKey: "k", fetchFn }).fetchRwaInfo(Array.from({ length: 120 }, (_, i) => i + 1));
    assert.equal(info.size, 120);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url.pathname, "/v5/real-world-assets/info");
  });

  it("walks an issuer's token pages", async () => {
    const { calls, fetchFn } = fakeFetch((url) => {
      const start = Number(url.searchParams.get("start"));
      const tokens = Array.from({ length: start === 1 ? 250 : 10 }, (_, i) => ({ crypto_id: start + i, symbol: `T${start + i}`, name: "t", rwa_id: 1 }));
      return { status: 200, body: { status: { error_code: "0" }, data: { name: "Backed Assets", website: "https://x", issuer_id: "abc", tokens, has_more: start === 1 } } };
    });
    const page = await createCmcClient({ apiKey: "k", fetchFn }).fetchIssuer("abc");
    assert.equal(page.tokens.length, 260);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url.searchParams.get("issuer_id"), "abc");
  });

  it("names the HTTP status when CMC answers with something other than JSON", async () => {
    const fetchFn = async (): Promise<Response> => new Response("<html>bad gateway</html>", { status: 502 });
    await assert.rejects(createCmcClient({ apiKey: "k", fetchFn }).fetchInfo([1]), /HTTP 502/);
  });
});
