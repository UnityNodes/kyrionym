# API friction log

What the CoinMarketCap API enabled and where it got in the way. Every entry was hit live; the date is when it was observed.

## What it enabled

- `/v5/real-world-assets/quotes/latest` returns every wrapper of an asset in `tokens[]` with its own price, market cap, volume and a regular `crypto_id`. That one field is what makes a per-wrapper verdict possible: the wrapper links to the rest of the CMC API.
- `/v2/cryptocurrency/info?id=` returns `platform.token_address` and a full `contract_address[]` list per chain, so a wallet holding can be matched to a wrapper without a second data source.
- Cheap: the whole RWA universe (map of 7,811 assets plus quotes for the 915 with tokens) cost 4 credits.

## Where it got in the way

### 2026-11-23

1. **Unknown paths look like an outage.** `GET /v5/real-world-assets/banana` returns HTTP 200 with `error_code: "500"` and "The system is busy, please try again later!". A client with retries will retry a typo forever. We check every new path against a fake one before concluding anything.
2. **Sort direction defaults to ascending.** `assets/list?sort=tokenized_market_cap` returns assets with market cap 0 first. It needs `sort_dir=desc`.
3. **Page size limit is unnamed.** `limit=250` works on `assets/list` and `map`; `limit=500` returns `4001 Invalid parameter.` without saying which parameter or the maximum.
4. **Counts disagree.** `assets/list` reports `total_size: 7942`; paging `map` to the end yields 7,811 rows. One `assets/list` row (GOOG) had `rwa_id: null`.
5. **`error_code` type differs by family.** RWA endpoints return the string `"0"`, `/v2/cryptocurrency/info` returns the number `0`.
6. **Most wrappers have no price.** Of 915 assets with tokens, 553 have no wrapper with a price. 875 wrappers have `price: null`, 23 have `price: 0`.
7. **`tradfi_markets` is not a traditional market.** 902 of 915 assets list exactly one venue, Binance (its stock product); 13 list none. It cannot be used to tell whether the underlying trades anywhere.
8. **No unit field per wrapper.** Nothing in the response says a wrapper is priced per gram, per troy ounce, or per pre-split share. Gold has two wrappers priced per gram (CGO, VNXAU at about $116 against $3,622 per ounce for XAUt and PAXG); NFLXon trades at 10.05x the other Netflix wrappers.
9. **`average_tokenized_price` mixes units.** It is volume-weighted across wrappers regardless of unit. KLAC shows an average of $1,138.50 while its wrappers sit at $131.68, $133.77 and $1,344.27; the weighted mean of those by `volume_24h` reproduces $1,138.50. NOW shows $377.59 with wrappers at $89.59 to $108.42 and $447.86. The average describes no wrapper anyone holds.
10. **Market cap 0 with real volume.** Silver has `tokenized_market_cap: 0` and every silver wrapper has `market_cap: 0`, while KAG reports $79k of 24h volume.
11. **`market-pairs/list` is still 403.** `error_code 1006` "Your API Key subscription plan doesn't support this endpoint." on a key whose `/v1/key/info` shows 450,000 monthly credits and 600 requests per minute.
12. **Address lookup does not say which chain matched.** `/v2/cryptocurrency/info?address=` finds a token by any of its chain addresses (an Ondo BNB Chain address returns NFLXon) and is case-insensitive. When one address is deployed on several chains (Backed's KLACx on Ethereum, Ink, Mantle and BNB Chain) it returns one id and the token's primary `platform` (Solana), not the chain that was asked about. Two different tokens sharing an address on different chains could not be told apart.
13. **Unknown address gives a misleading error.** An address that is not a listed token returns `400 Invalid value for 'slug': 'null'`.
14. **Wrappers without a symbol.** 5 of 1,814 entries in `tokens[]` have `symbol: null` and `name: null` while carrying a `crypto_id` (four with issuer "NA (Derivatives)", one with no issuer). A parser that requires a symbol rejects the whole batch.
