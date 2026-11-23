import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const RAW_DIR = join(process.cwd(), "data", "raw");
const OUT_FILE = join(process.cwd(), "data", "spike-result.json");
const DEVIATION = 0.25;
const UNIT_TOLERANCE = 0.05;
const SPLIT_TOLERANCE = 0.02;
const CONCENTRATION = 0.9;
const UNIT_FACTORS = [
  { factor: 31.1035, label: "grams per troy ounce" },
  { factor: 32.1507, label: "troy ounces per kilogram" },
  { factor: 28.3495, label: "grams per avoirdupois ounce" },
  { factor: 1000, label: "x1000" },
  { factor: 100, label: "x100" },
  { factor: 10, label: "x10" },
];
const SPLIT_FACTORS = Array.from({ length: 49 }, (_, i) => i + 2).filter((n) => n !== 10);

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function near(value, target, tolerance) {
  return Math.abs(value / target - 1) <= tolerance;
}

function explainRatio(ratio) {
  const big = ratio >= 1 ? ratio : 1 / ratio;
  const direction = ratio >= 1 ? "above" : "below";
  const unit = UNIT_FACTORS.find((u) => near(big, u.factor, UNIT_TOLERANCE));
  if (unit) return { kind: "unit", detail: `${unit.label}, ${direction}` };
  const split = SPLIT_FACTORS.find((n) => near(big, n, SPLIT_TOLERANCE));
  if (split) return { kind: "split_like", detail: `${split}:1, ${direction}` };
  return { kind: "unexplained", detail: direction };
}

async function loadQuotes() {
  const files = (await readdir(RAW_DIR)).filter((f) => f.startsWith("quotes-")).sort();
  const assets = [];
  for (const f of files) {
    const body = JSON.parse(await readFile(join(RAW_DIR, f), "utf8"));
    assets.push(...body.data.rwa_assets);
  }
  return assets;
}

function analyzeAsset(asset) {
  const tokens = asset.tokens ?? [];
  const priced = tokens.filter((t) => typeof t.price === "number" && t.price > 0);
  if (priced.length < 2) return null;
  const totalVolume = priced.reduce((s, t) => s + (t.volume_24h ?? 0), 0);
  const top = priced.reduce((a, b) => ((b.volume_24h ?? 0) > (a.volume_24h ?? 0) ? b : a));
  const concentration = totalVolume > 0 ? (top.volume_24h ?? 0) / totalVolume : null;
  const wrappers = priced.map((t) => {
    const others = priced.filter((o) => o !== t).map((o) => o.price);
    const reference = median(others);
    const ratio = t.price / reference;
    const deviates = Math.abs(ratio - 1) > DEVIATION;
    return {
      symbol: t.symbol,
      name: t.name,
      issuer: t.issuer_name,
      crypto_id: t.crypto_id,
      price: t.price,
      reference,
      ratio,
      vs_average: asset.average_tokenized_price ? t.price / asset.average_tokenized_price : null,
      market_cap: t.market_cap,
      volume_24h: t.volume_24h,
      deviates,
      explanation: deviates ? explainRatio(ratio) : null,
    };
  });
  return {
    rwa_id: asset.rwa_id,
    symbol: asset.symbol,
    name: asset.name,
    asset_type: asset.asset_type,
    rank: asset.rwa_rank,
    average_tokenized_price: asset.average_tokenized_price,
    tokens_total: tokens.length,
    tokens_priced: priced.length,
    tradfi_markets: (asset.tradfi_markets ?? []).map((m) => m.exchange?.name),
    volume_total: totalVolume,
    concentration,
    top_volume_wrapper: top.symbol,
    wrappers,
  };
}

const assets = await loadQuotes();
const groups = assets.map(analyzeAsset).filter(Boolean);
const flagged = groups.flatMap((g) => g.wrappers.filter((w) => w.deviates).map((w) => ({ asset: g, wrapper: w })));
const byKind = flagged.reduce((acc, f) => ({ ...acc, [f.wrapper.explanation.kind]: (acc[f.wrapper.explanation.kind] ?? 0) + 1 }), {});
const flaggedAssets = new Set(flagged.map((f) => f.asset.rwa_id));
const summary = {
  assets_with_tokens: assets.length,
  assets_with_2plus_tokens: assets.filter((a) => (a.tokens ?? []).length >= 2).length,
  assets_with_2plus_priced: groups.length,
  assets_with_deviation: flaggedAssets.size,
  wrappers_deviating: flagged.length,
  wrappers_by_explanation: byKind,
  assets_empty_tradfi: assets.filter((a) => !(a.tradfi_markets ?? []).length).length,
  groups_concentrated: groups.filter((g) => g.concentration !== null && g.concentration >= CONCENTRATION).length,
  groups_zero_volume: groups.filter((g) => g.volume_total === 0).length,
};
await writeFile(OUT_FILE, JSON.stringify({ summary, groups }, null, 1));
console.log(JSON.stringify(summary, null, 1));
const fmt = (n) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toPrecision(3));
for (const { asset, wrapper } of flagged.sort((a, b) => a.asset.rank - b.asset.rank)) {
  console.log(
    [
      asset.symbol,
      asset.asset_type,
      `#${asset.rank}`,
      wrapper.symbol,
      wrapper.issuer,
      `$${fmt(wrapper.price)} vs $${fmt(wrapper.reference)}`,
      `x${fmt(wrapper.ratio)}`,
      `${wrapper.explanation.kind} (${wrapper.explanation.detail})`,
      `mcap ${fmt(wrapper.market_cap ?? 0)}`,
      `vol ${fmt(wrapper.volume_24h ?? 0)}`,
      `tradfi [${asset.tradfi_markets.join(",")}]`,
    ].join(" | "),
  );
}
