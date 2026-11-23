import { createCmcClient } from "../src/cmc/client.ts";
import { assessAsset } from "../src/engine/assess.ts";
import { hasPrice } from "../src/engine/consensus.ts";
import { formatRatio, formatUsd } from "../src/engine/format.ts";
import type { AssetReport, Verdict, WrapperVerdict } from "../src/engine/types.ts";

const HISTORY_DAYS = 30;

function out(line = ""): void {
  process.stdout.write(`${line}\n`);
}

function name(w: WrapperVerdict): string {
  return `${w.wrapper.symbol ?? `#${w.wrapper.cryptoId}`} (${w.wrapper.issuer ?? "no issuer"})`;
}

function historyCell(w: WrapperVerdict): string {
  const h = w.history;
  return h ? `${formatRatio(h.min)} to ${formatRatio(h.max)} vs ${h.peerSymbol ?? `#${h.peerCryptoId}`}, ${h.days} d` : "no history";
}

function rows(reports: readonly AssetReport[], verdict: Verdict): readonly (readonly [AssetReport, WrapperVerdict])[] {
  return reports.flatMap((r) => r.wrappers.filter((w) => w.verdict === verdict).map((w) => [r, w] as const));
}

function table(title: string, list: readonly (readonly [AssetReport, WrapperVerdict])[]): void {
  out(`## ${title} (${list.length})`);
  out();
  out("| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |");
  out("|---|---|---|---|---|---|---|");
  for (const [r, w] of list) {
    const price = w.wrapper.price === null ? "-" : formatUsd(w.wrapper.price);
    const consensus = r.consensus ? formatUsd(r.consensus.price) : "-";
    const today = w.ratio === null ? "-" : formatRatio(w.ratio);
    out(`| ${r.asset.symbol} | ${name(w)} | ${price} | ${consensus} | ${today} | ${historyCell(w)} | ${w.unit?.label ?? ""} |`);
  }
  out();
}

const client = createCmcClient({ apiKey: process.env.CMC_API_KEY, fetchFn: fetch });
const assets = await client.fetchQuotes(await client.fetchTokenizedIds());
const comparable = assets.flatMap((a) => {
  const priced = a.wrappers.filter(hasPrice);
  return priced.length >= 2 ? priced.map((w) => w.cryptoId) : [];
});
const history = await client.fetchHistory(comparable, HISTORY_DAYS);
const reports = assets.map((a) => assessAsset(a, history));
const issuers = await client.fetchIssuers();
const all = reports.flatMap((r) => r.wrappers);
const counts = all.reduce<Record<string, number>>((acc, w) => ({ ...acc, [w.verdict]: (acc[w.verdict] ?? 0) + 1 }), {});

out(`Generated ${new Date().toISOString()} by \`pnpm audit:cmc\` from live CoinMarketCap data.`);
out();
out(`Assets with tokens: ${reports.length}. Wrappers: ${all.length}. Wrappers with ${HISTORY_DAYS}-day history: ${history.size}.`);
out();
out("| Verdict | Wrappers |");
out("|---|---|");
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) out(`| ${k} | ${v} |`);
out();
out(`## CMC average_tokenized_price that matches no wrapper (${reports.filter((r) => r.cmcAverage.misleading).length})`);
out();
out("| Asset | CMC average | Consensus of wrappers | Ratio |");
out("|---|---|---|---|");
for (const r of reports.filter((x) => x.cmcAverage.misleading)) {
  out(`| ${r.asset.symbol} | ${formatUsd(r.cmcAverage.value ?? 0)} | ${r.consensus ? formatUsd(r.consensus.price) : "-"} | ${r.cmcAverage.ratio === null ? "-" : formatRatio(r.cmcAverage.ratio)} |`);
}
out();
const FLAGGED: readonly Verdict[] = ["DIFFERENT_UNIT", "UNRELIABLE_PRICE", "DIVERGENT", "STALE"];
out("## Issuers with flagged wrappers");
out();
out("| Issuer | Priced wrappers | Different unit | Unreliable price | Divergent | Stale |");
out("|---|---|---|---|---|---|");
for (const issuer of issuers) {
  const own = all.filter((w) => w.wrapper.issuerId === issuer.issuerId);
  const count = (v: Verdict): number => own.filter((w) => w.verdict === v).length;
  if (!own.some((w) => FLAGGED.includes(w.verdict))) continue;
  out(`| ${issuer.name} | ${own.filter((w) => w.wrapper.price !== null && w.wrapper.price > 0).length} | ${count("DIFFERENT_UNIT")} | ${count("UNRELIABLE_PRICE")} | ${count("DIVERGENT")} | ${count("STALE")} |`);
}
out();
table("Unreliable CoinMarketCap price", rows(reports, "UNRELIABLE_PRICE"));
table("Different unit, steady over the month", rows(reports, "DIFFERENT_UNIT"));
table("Divergent", rows(reports, "DIVERGENT"));
table("Stale", rows(reports, "STALE"));
process.stderr.write(`CMC credits used: ${client.creditsUsed()}\n`);
