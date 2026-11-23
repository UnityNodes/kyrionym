import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCmcClient, type CmcClient } from "../src/cmc/client.ts";
import { assessAsset } from "../src/engine/assess.ts";
import { formatUsd } from "../src/engine/format.ts";
import type { AssetReport, Verdict } from "../src/engine/types.ts";
import { judgePositions } from "../src/positions.ts";
import { buildAddressIndex, type AddressIndex } from "../src/wallet/address-index.ts";
import { CHAINS } from "../src/wallet/chains.ts";
import { createEvmReader } from "../src/wallet/evm.ts";
import { detectOwnerKind, readWallet } from "../src/wallet/read.ts";
import { createSolanaReader } from "../src/wallet/solana.ts";
import type { Chain, ChainReader, ContractEntry } from "../src/wallet/types.ts";

const CACHE_FILE = join(process.cwd(), "data", "cache", "contract-entries.json");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SEVERITY: readonly Verdict[] = ["UNRELIABLE_PRICE", "DIFFERENT_UNIT", "DIVERGENT", "STALE", "NO_CONSENSUS", "THIN", "NO_PEERS", "NO_PRICE", "SAME_UNIT"];
const HISTORY_DAYS = 30;

interface CachedEntries {
  readonly fetchedAt: string;
  readonly entries: readonly ContractEntry[];
  readonly rejectedIds: readonly number[];
}

function out(line = ""): void {
  process.stdout.write(`${line}\n`);
}

function isCachedEntries(value: unknown): value is CachedEntries {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.fetchedAt === "string" && Array.isArray(v.entries) && Array.isArray(v.rejectedIds);
}

async function readCache(): Promise<CachedEntries | null> {
  const text = await readFile(CACHE_FILE, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (text === null) return null;
  const cached: unknown = JSON.parse(text);
  if (!isCachedEntries(cached)) {
    process.stderr.write(`ignoring malformed cache ${CACHE_FILE}\n`);
    return null;
  }
  return Date.now() - Date.parse(cached.fetchedAt) < CACHE_TTL_MS ? cached : null;
}

async function contractEntries(client: CmcClient, reports: readonly AssetReport[]): Promise<CachedEntries> {
  const cached = await readCache();
  if (cached) return cached;
  const ids = [...new Set(reports.flatMap((r) => r.wrappers.map((w) => w.wrapper.cryptoId)))];
  const info = await client.fetchInfo(ids);
  const fresh = { fetchedAt: new Date().toISOString(), entries: info.entries, rejectedIds: info.rejectedIds };
  await mkdir(join(process.cwd(), "data", "cache"), { recursive: true });
  await writeFile(CACHE_FILE, JSON.stringify(fresh));
  return fresh;
}

function readerFor(index: AddressIndex): (chain: Chain) => ChainReader {
  return (chain) => (chain.kind === "evm" ? createEvmReader(chain, index) : createSolanaReader(chain, index, fetch));
}

function printCoverage(index: AddressIndex, rejected: number): void {
  const elsewhere = [...index.unsupported].sort((a, b) => b[1] - a[1]).map(([platform, n]) => `${platform} ${n}`);
  const malformed = [...index.invalid].map(([chain, n]) => `${chain} ${n}`);
  if (elsewhere.length > 0) out(`  not checked, wrappers on other chains: ${elsewhere.join(", ")}`);
  if (malformed.length > 0) out(`  not checked, malformed contract addresses from CMC: ${malformed.join(", ")}`);
  if (rejected > 0) out(`  not checked, ${rejected} wrappers CMC info rejected as unknown ids`);
}

function printReport(report: AssetReport): void {
  const average = report.cmcAverage.misleading && report.cmcAverage.value !== null ? `  CMC average ${formatUsd(report.cmcAverage.value)} matches no wrapper` : "";
  out(`${report.asset.symbol} (${report.asset.name})${average}`);
  for (const w of report.wrappers) {
    out(`  ${w.verdict.padEnd(14)} ${(w.wrapper.symbol ?? `#${w.wrapper.cryptoId}`).padEnd(10)} ${(w.wrapper.issuer ?? "").padEnd(20)} ${w.evidence}`);
  }
}

async function checkWallet(owner: string, client: CmcClient, reports: readonly AssetReport[]): Promise<void> {
  const cached = await contractEntries(client, reports);
  const index = buildAddressIndex(cached.entries, CHAINS);
  const wallet = await readWallet(owner, index, CHAINS, readerFor(index));
  const { positions, unmatched } = judgePositions(wallet.holdings, reports);
  const sorted = [...positions].sort((a, b) => SEVERITY.indexOf(a.verdict.verdict) - SEVERITY.indexOf(b.verdict.verdict));
  const flagged = positions.filter((p) => p.verdict.verdict !== "SAME_UNIT").length;
  const complete = wallet.unread.length === 0 && wallet.chainsRead.length > 0;
  out(`${owner}: read ${wallet.chainsRead.join(", ") || "no chains"}`);
  for (const u of wallet.unread) out(`  could not read ${u.chainKey}: ${u.reason}`);
  if (wallet.failedContracts.length > 0) out(`  balance unknown for ${wallet.failedContracts.length} wrapper contracts whose balanceOf call failed`);
  if (positions.length > 0) out(`  ${positions.length} positions, ${flagged} not plainly the same unit as the other wrappers`);
  else out(complete ? "  no tokenized asset wrappers held on the chains read" : "  holdings unknown: not every chain could be read");
  printCoverage(index, cached.rejectedIds.length);
  for (const p of sorted) {
    const value = p.valueUsd === null ? "value unknown" : formatUsd(p.valueUsd);
    const equivalent = p.inConsensusUnits === null ? "" : ` = ${p.inConsensusUnits.toPrecision(4)} ${p.asset.symbol} in the unit other wrappers use`;
    out(`  ${p.verdict.verdict.padEnd(14)} ${p.holding.amount} ${p.verdict.wrapper.symbol ?? p.holding.contract} on ${p.holding.chainKey} (${value})${equivalent}`);
    out(`  ${"".padEnd(14)} ${p.verdict.evidence}${p.ambiguousContract ? " [contract claimed by more than one CMC listing]" : ""}`);
  }
  for (const h of unmatched) out(`  held ${h.amount} of ${h.contract} on ${h.chainKey}, listed by CMC but not in today's quotes`);
}

function checkSymbol(symbol: string, reports: readonly AssetReport[]): void {
  const wanted = symbol.toUpperCase();
  const found = reports.filter((r) => r.asset.symbol.toUpperCase() === wanted || r.wrappers.some((w) => w.wrapper.symbol?.toUpperCase() === wanted));
  if (found.length === 0) out(`no tokenized asset or wrapper named ${symbol}`);
  found.forEach(printReport);
}

const target = process.argv[2];
if (!target) {
  process.stderr.write("usage: pnpm check <wallet address | symbol>\n");
  process.exit(2);
}
const client = createCmcClient({ apiKey: process.env.CMC_API_KEY, fetchFn: fetch });
const assets = await client.fetchQuotes(await client.fetchTokenizedIds());
const comparable = assets.flatMap((a) => {
  const priced = a.wrappers.filter((w) => w.price !== null && w.price > 0);
  return priced.length >= 2 ? priced.map((w) => w.cryptoId) : [];
});
const history = await client.fetchHistory(comparable, HISTORY_DAYS);
const reports = assets.map((a) => assessAsset(a, history));
if (detectOwnerKind(target) === null) checkSymbol(target, reports);
else await checkWallet(target, client, reports);
process.stderr.write(`CMC credits used: ${client.creditsUsed()}\n`);
