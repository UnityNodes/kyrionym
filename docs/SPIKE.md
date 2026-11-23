# Spike: do wrappers of the same asset disagree, and why (2026-11-23)

> Superseded by [AUDIT.md](AUDIT.md). This spike judged each wrapper on one day's prices. Thirty days of history later showed that some of the cases below are not units: NFLXon (Ondo) and CRWDX (Backed) jump between price levels, and the silver GRAMS line was distorted by a bad KAG price. The go decision stands; the verdicts in AUDIT.md replace the reading here.

Scripts: `scripts/spike-pull.mjs` (needs `CMC_API_KEY`), `scripts/spike-analyze.mjs`. Raw responses land in `data/raw/` (gitignored). Cost: 4 credits for the full pull.

Method: every asset from `/v5/real-world-assets/map` with `has_tokens`, quoted with `/v5/real-world-assets/quotes/latest` in batches of 250. Each priced wrapper is compared with the median price of the other wrappers of the same asset. Above 25% off, the ratio is tested against unit factors (31.1035, 32.1507, 28.3495, 10, 100, 1000, within 5%) and integer share ratios (within 2%).

## Counts

| | |
|---|---|
| Assets with tokens | 915 (786 stock, 125 etf, 4 commodity) |
| Assets with 2+ wrappers | 313 |
| Assets with 2+ priced wrappers | 198 |
| Assets with a wrapper more than 25% off | 15 |
| Wrappers more than 25% off | 25 |
| Groups where one wrapper holds 90%+ of volume | 111 of 198 |

## Wrappers in a different unit, with real market cap and volume

| Asset | Wrapper (issuer) | Price | Others | Ratio | Reading |
|---|---|---|---|---|---|
| GOLD | CGO (Comtech Gold) | $116.68 | $3,622 to $3,636 | 1/31.1 | priced per gram; $16.5M cap, $748k volume |
| GOLD | VNXAU (VNX) | $115.85 | $3,622 to $3,636 | 1/31.3 | priced per gram; $4.9M cap |
| NFLX | NFLXon (Ondo) | $576.07 | $57.23 to $57.42 | 10.05 | one token per 10 current shares |
| KLAC | KLACon (Ondo) vs KLACx (Backed) | $1,344.27 | $131.68, $133.77 | 10.2 | share basis differs by 10 |
| NOW | NOWon (Ondo) | $447.86 | $89.59, $89.70 | 4.99 | share basis differs by 5 |
| SNDK | SNDKon (Ondo), SNDK (Backpack) | $672.29, $673.76 | $84.02 to $84.20 | 8.0 | share basis differs by 8 |
| CRWD | CRWDon (Ondo); CRWDX (Backed) | $895.03; $73.27 | $223.45 | 4.0; 1/3.05 | three price levels for one stock |
| SPCX | tSpaceX (Tessera), SPACEX (PreStocks) | $507.95, $531.14 | $126.50 to $132.03 | 3.9, 4.0 | pre-IPO wrappers on a different share basis |

Also in a different unit but with no market cap or volume: SILVER GRAMS (1/30.8), CVNA CVNAon (4.93), SNDK wSNDKx (16.8).

## Stale or dead wrappers (zero volume, off by 25% to 75%)

TSLA on Hyperliquid ($201.96 against $359.42 to $359.98), QQQ on Hyperliquid ($1,099.75 against $627.03 to $631.20), wMUx ($802.67 against $632.49 to $633.95), and Robinhood RGTI, LUNR, FLNC (+28% to +38%, no volume).

## Not measurable from the API

"No underlying trading" cannot come from `tradfi_markets`: 902 of 915 assets list only Binance. The SpaceX pre-IPO wrappers are found by their price ratio, not by a missing market.
