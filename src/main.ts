import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createHandler } from "./app/http.ts";
import { createRateLimiter } from "./app/rate-limit.ts";
import { createService } from "./app/service.ts";
import { createFileSnapshots } from "./app/snapshot.ts";
import { createCmcClient } from "./cmc/client.ts";
import type { AddressIndex } from "./wallet/address-index.ts";
import { CHAINS } from "./wallet/chains.ts";
import { createEvmReader } from "./wallet/evm.ts";
import { createSolanaReader } from "./wallet/solana.ts";
import type { Chain, ChainReader } from "./wallet/types.ts";

const QUOTE_TTL_MS = 5 * 60 * 1000;
const INDEX_TTL_MS = 24 * 60 * 60 * 1000;
const HISTORY_TTL_MS = 24 * 60 * 60 * 1000;
const WALLET_CHECKS_PER_MINUTE = 20;
const REQUESTS_PER_MINUTE = 240;
const DEFAULT_PORT = 8787;
const REQUEST_TIMEOUT_MS = 30_000;
const HEADERS_TIMEOUT_MS = 10_000;
const MAX_CONNECTIONS = 256;
const REFRESH_EVERY_MS = 60 * 60 * 1000;

function readerFor(index: AddressIndex): (chain: Chain) => ChainReader {
  return (chain) => (chain.kind === "evm" ? createEvmReader(chain, index) : createSolanaReader(chain, index, fetch));
}

const port = Number(process.env.PORT ?? DEFAULT_PORT);
const host = process.env.HOST ?? "127.0.0.1";
const trustProxy = process.env.TRUST_PROXY === "1";
const stateDir = process.env.STATE_DIRECTORY?.split(":")[0];
if (!Number.isInteger(port) || port <= 0) throw new Error(`PORT is not a valid port: ${process.env.PORT}`);
if (trustProxy && host !== "127.0.0.1" && host !== "::1") throw new Error("TRUST_PROXY=1 needs HOST bound to loopback, or X-Forwarded-For can be spoofed");

const service = createService({
  cmc: createCmcClient({ apiKey: process.env.CMC_API_KEY, fetchFn: fetch }),
  chains: CHAINS,
  readerFor,
  now: Date.now,
  quoteTtlMs: QUOTE_TTL_MS,
  indexTtlMs: INDEX_TTL_MS,
  historyTtlMs: HISTORY_TTL_MS,
  ...(stateDir ? { snapshots: createFileSnapshots(stateDir, (line) => process.stderr.write(`${line}\n`)) } : {}),
});
const limiter = createRateLimiter({ limit: REQUESTS_PER_MINUTE, windowMs: 60_000, now: Date.now });
const walletLimiter = createRateLimiter({ limit: WALLET_CHECKS_PER_MINUTE, windowMs: 60_000, now: Date.now });
const webDir = fileURLToPath(new URL("../web/", import.meta.url));
const server = createServer(createHandler({ service, limiter, walletLimiter, trustProxy, webDir }));
server.requestTimeout = REQUEST_TIMEOUT_MS;
server.headersTimeout = HEADERS_TIMEOUT_MS;
server.maxConnections = MAX_CONNECTIONS;

process.on("unhandledRejection", (reason) => process.stderr.write(`unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}\n`));
process.on("uncaughtException", (error) => {
  process.stderr.write(`uncaught exception, exiting: ${error.stack ?? error.message}\n`);
  process.exit(1);
});

server.listen(port, host, () => process.stderr.write(`kyrionym listening on http://${host}:${port}\n`));
function warm(): void {
  service.warm().then(
    () => process.stderr.write(`${new Date().toISOString()} caches warm\n`),
    (error: unknown) => process.stderr.write(`warm-up failed, next request will retry: ${error instanceof Error ? error.message : String(error)}\n`),
  );
}
warm();
setInterval(warm, REFRESH_EVERY_MS).unref();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
  });
}
