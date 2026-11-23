import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const BASE = "https://pro-api.coinmarketcap.com";
const PAGE_SIZE = 250;
const QUOTE_BATCH = Number(process.env.QUOTE_BATCH ?? 250);
const OUT_DIR = join(process.cwd(), "data", "raw");

const key = process.env.CMC_API_KEY;
if (!key) {
  console.error("CMC_API_KEY is not set");
  process.exit(1);
}

let creditsSpent = 0;

async function get(path) {
  const res = await fetch(BASE + path, { headers: { "X-CMC_PRO_API_KEY": key, Accept: "application/json" } });
  const body = await res.json();
  const code = String(body?.status?.error_code ?? "");
  creditsSpent += Number(body?.status?.credit_count ?? 0);
  if (!res.ok || code !== "0") {
    throw new Error(`${path} -> HTTP ${res.status} error_code ${code} ${body?.status?.error_message ?? ""}`);
  }
  if (!body.data || !Array.isArray(body.data.rwa_assets)) {
    throw new Error(`${path} -> unexpected body shape`);
  }
  return body;
}

async function save(name, body) {
  await writeFile(join(OUT_DIR, name), JSON.stringify(body));
}

async function pullMap() {
  const all = [];
  for (let start = 1, page = 1; ; start += PAGE_SIZE, page++) {
    const body = await get(`/v5/real-world-assets/map?start=${start}&limit=${PAGE_SIZE}`);
    await save(`map-${String(page).padStart(3, "0")}.json`, body);
    const rows = body.data.rwa_assets;
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  const unique = new Set(all.map((a) => a.rwa_id ?? `null:${a.slug}`));
  if (unique.size !== all.length) {
    console.warn(`map: ${all.length} rows, ${unique.size} unique ids (paging overlap or null ids)`);
  }
  return all;
}

async function pullQuotes(ids) {
  const assets = [];
  for (let i = 0, batch = 1; i < ids.length; i += QUOTE_BATCH, batch++) {
    const chunk = ids.slice(i, i + QUOTE_BATCH);
    const body = await get(`/v5/real-world-assets/quotes/latest?rwa_id=${chunk.join(",")}`);
    await save(`quotes-${String(batch).padStart(3, "0")}.json`, body);
    const got = body.data.rwa_assets;
    if (got.length !== chunk.length) {
      console.warn(`quotes batch ${batch}: asked ${chunk.length}, got ${got.length}`);
    }
    assets.push(...got);
  }
  return assets;
}

await mkdir(OUT_DIR, { recursive: true });
const map = await pullMap();
const withTokens = map.filter((a) => a.has_tokens === true && Number.isInteger(a.rwa_id));
const nullIds = map.filter((a) => !Number.isInteger(a.rwa_id)).length;
console.log(`map: ${map.length} assets, ${withTokens.length} with tokens, ${nullIds} without rwa_id`);
const quotes = await pullQuotes(withTokens.map((a) => a.rwa_id));
console.log(`quotes: ${quotes.length} assets`);
console.log(`credits spent: ${creditsSpent}`);
