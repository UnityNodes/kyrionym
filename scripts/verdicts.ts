import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseQuotesLatest } from "../src/cmc/quotes.ts";
import { assessAsset } from "../src/engine/assess.ts";
import type { AssetReport, Verdict } from "../src/engine/types.ts";

const RAW_DIR = join(process.cwd(), "data", "raw");
const SHOWN: readonly Verdict[] = ["DIFFERENT_UNIT", "DIVERGENT", "STALE"];

async function loadReports(): Promise<readonly AssetReport[]> {
  const files = (await readdir(RAW_DIR)).filter((f) => f.startsWith("quotes-")).sort();
  const bodies = await Promise.all(files.map(async (f) => JSON.parse(await readFile(join(RAW_DIR, f), "utf8")) as unknown));
  return bodies.flatMap((b) => parseQuotesLatest(b)).map((a) => assessAsset(a));
}

const reports = await loadReports();
const verdicts = reports.flatMap((r) => r.wrappers.map((w) => ({ report: r, w })));
const counts = verdicts.reduce<Record<string, number>>((acc, { w }) => ({ ...acc, [w.verdict]: (acc[w.verdict] ?? 0) + 1 }), {});
const misleading = reports.filter((r) => r.cmcAverage.misleading);

process.stdout.write(`assets ${reports.length}, wrappers ${verdicts.length}\n${JSON.stringify(counts)}\n`);
process.stdout.write(`CMC average off the consensus: ${misleading.map((r) => r.asset.symbol).join(", ") || "none"}\n\n`);
for (const { report, w } of verdicts.filter(({ w }) => SHOWN.includes(w.verdict))) {
  process.stdout.write(`${w.verdict.padEnd(14)} ${report.asset.symbol.padEnd(7)} ${(w.wrapper.symbol ?? `#${w.wrapper.cryptoId}`).padEnd(9)} ${(w.wrapper.issuer ?? "").padEnd(20)} ${w.evidence}\n`);
}
