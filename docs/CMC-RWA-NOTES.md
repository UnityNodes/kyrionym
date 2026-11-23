# CMC RWA notes (verified 2026-11-23 against the official reference, and 2026-09-22 with a live Basic key)

Base `https://pro-api.coinmarketcap.com`, header `X-CMC_PRO_API_KEY`, all GET. RWA endpoints need a key; the keyless `/public-api/` path returns 403 for them (it works for `/v2/cryptocurrency/info`).

## Endpoints (all under /v5/real-world-assets)
- `map`: id map, `asset_type` filter, `rwa_id`, `has_tokens`. No data.
- `info`: metadata, param `rwa_id` (not `id` or `slug`, that gives 400).
- `assets/list`: `average_tokenized_price`, `tokenized_market_cap`, `tokenized_volume_24h`, sortable. Cost 1 credit per 250 assets.
- `quotes/latest`: per asset `tokens[]` (symbol, name, price, crypto_id, issuer_id, issuer_name, market_cap, volume_24h) and `tradfi_markets[]` (exchange, ticker, market_url). 1 credit per 250 assets. Nemea measured: 60 ids = 1 credit.
- `market-pairs/list`: venues per asset. 403 on Basic in September, Startup should include it (verify first).
- `quotes/historical`: daily from 2020, hourly 1 month on Startup, no OHLCV, empty `quotes` when `has_tokens` is false. 1 credit per 100 data points.
- `issuers/list`, `issuers`: issuer to tokens.

`asset_type`: stock, commodity, currency, government_security, etf, real_estate. About 7,900 assets at release.

## Not in the API
NAV, reserves, yield, redemption terms, custody, attestation links, contract addresses, chain names, holders, and the TradFi price of the underlying (only exchange names). A premium against the real price cannot be computed; compare wrappers against each other.

## Gotchas
- RWA lives under `/v5/`. A non-existent v3 path returns HTTP 200 with error_code 500 "The system is busy", not 404. Check against a fake path before concluding an endpoint is missing.
- `error_code` is a string in some endpoints.
- Wrappers measure different units and the response says nothing about it: GRAMS (silver in grams vs per-ounce average) -93%, XAGX +112%, SPACEX +272%. Nemea treated a deviation above 25% as a different unit, not as drift.
- Basic plan: 15,000 credits per month, 50 requests per minute. Startup is $79 per month (450,000 credits, 600 rpm) and is granted free to participants.
- Docs disagree on whether the Startup plan lasts until submissions close or reverts to Basic when they close. Do not assume it survives judging.

## Wallet to token mapping
- `/v2/cryptocurrency/info?address=0x...` returns the token keyed by crypto id, works on Basic and keyless. The documented field is `platform.token_address` (not `contract_address`). Behaviour for one address on several chains and the chain selector are undocumented.
- Safer path: take every `crypto_id` from `quotes/latest` `tokens[]`, look each up once with `/v2/cryptocurrency/info?id=` and cache an address to crypto_id table, then match wallet holdings from Blockscout against it.
- `/v1/cryptocurrency/map` also exposes `token_address` per entry.

## Round 1 reference (for positioning)
Winners: Investor Intel, Forwarding Address, Parity Radar. Two of three were RWA. The common column was a verdict, not an event feed; two of three named the evidence row. Source: the team's own notes from the Round 1 results; not confirmed by a public winners page.
