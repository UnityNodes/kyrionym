# Audit of CoinMarketCap RWA wrapper prices

Kyrionym compares every tokenized wrapper of an asset with the other wrappers of the same asset, today and over the last 30 days. This file is the full-universe run of that check: every place where the CoinMarketCap data, read naively, would tell a holder something wrong about what they hold.

## Method

- **Data**: `/v5/real-world-assets/map` (every asset with tokens), `/v5/real-world-assets/quotes/latest` (each wrapper's price, volume and issuer), `/v2/cryptocurrency/ohlcv/historical` (30 daily closes per wrapper), `/v5/real-world-assets/issuers/list`.
- **Consensus**: the price level that most priced wrappers of the asset agree on within 25% (ties go to 24h volume). The API has no price for the underlying itself, so wrappers are compared with each other.
- **History**: each wrapper's daily close is divided by the close of every other consensus wrapper. The steadiest pair is kept, and the evidence names it.
- **Different unit**: the wrapper sits away from the consensus, its ratio to the steadiest peer was more than 25% off its usual level on fewer than 3 of the days with data (at least 10), and that usual level matches a unit factor (31.1035 grams per troy ounce, 10, 100, 1000, or a whole share ratio from 2 to 20). A wrapper with under 10 days of history is judged on today's ratio alone, and its evidence row then carries no history clause.
- **Unreliable price**: even against the steadiest peer, the wrapper's CoinMarketCap price was more than 25% off its own usual level on 3 or more of the last 30 days.
- **Stale / divergent**: away from the consensus with no explained unit; stale when it does not trade, divergent when it does.

## What this does not claim

- Why a wrapper is on a different basis. A steady 10 : 1 ratio is consistent with a token that represents ten shares, or with a corporate action the wrapper has not followed; the API does not say which.
- That an unreliable price is wrong on any given day. It says the price moved between levels that no unit explains, so a value computed from it cannot be trusted.

## Reproduce

```bash
CMC_API_KEY=... pnpm audit:cmc
```

About 225 credits per run (history is about 1 credit per 100 daily closes).

## Snapshot

Generated 2026-11-23T08:41:58.735Z by `pnpm audit:cmc` from live CoinMarketCap data.

Assets with tokens: 915. Wrappers: 1814. Wrappers with 30-day history: 751.

| Verdict | Wrappers |
|---|---|
| NO_PRICE | 897 |
| SAME_UNIT | 516 |
| THIN | 208 |
| NO_PEERS | 164 |
| UNRELIABLE_PRICE | 16 |
| DIFFERENT_UNIT | 11 |
| STALE | 2 |

## CMC average_tokenized_price that matches no wrapper (2)

| Asset | CMC average | Consensus of wrappers | Ratio |
|---|---|---|---|
| KLAC | $1,139.77 | $133.41 | ×8.54 |
| NOW | $377.90 | $90.01 | ×4.20 |

## Issuers with flagged wrappers

| Issuer | Priced wrappers | Different unit | Unreliable price | Divergent | Stale |
|---|---|---|---|---|---|
| Backed Assets | 165 | 0 | 4 | 0 | 0 |
| Backpack | 14 | 1 | 0 | 0 | 0 |
| Comtech Gold | 1 | 1 | 0 | 0 | 0 |
| Hyperliquid Assets | 12 | 0 | 4 | 0 | 1 |
| Kinesis Assets | 1 | 0 | 1 | 0 | 0 |
| NA (Derivatives) | 172 | 0 | 1 | 0 | 0 |
| Ondo Assets | 212 | 5 | 1 | 0 | 0 |
| PreStocks Assets | 2 | 1 | 1 | 0 | 0 |
| Robinhood | 99 | 0 | 4 | 0 | 1 |
| Tessera Assets | 1 | 1 | 0 | 0 | 0 |
| Token | 1 | 1 | 0 | 0 | 0 |
| VNX | 1 | 1 | 0 | 0 | 0 |

## Unreliable CoinMarketCap price (16)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| SILVER | KAG (Kinesis Assets) | $42.81 | $42.41 | +0.9% | ×1/5.14 to +1.8% vs XAG, 30 d |  |
| MSFT | MSFT (Hyperliquid Assets) | $489.97 | $497.64 | -1.5% | -15.0% to +85.9% vs rMSFT, 30 d |  |
| MU | wMUx (Backed Assets) | $802.67 | $636.48 | +26.1% | -2.0% to +31.9% vs MUon, 30 d |  |
| TSLA | TSLA (Hyperliquid Assets) | $201.96 | $361.10 | -44.1% | -49.4% to -8.2% vs WTSLAX, 30 d |  |
| NFLX | NFLXon (Ondo Assets) | $576.37 | $57.43 | ×10.04 | ×3.53 to ×10.04 vs NFLX, 30 d |  |
| SNDK | wSNDKx (Backed Assets) | $1,414.95 | $84.94 | ×16.66 | ×7.84 to ×17.46 vs SNDK, 30 d |  |
| QBTS | QBTS (Robinhood) | $6.48 | $6.93 | -6.5% | -27.2% to +60.3% vs QBTSon, 30 d |  |
| CRWD | CRWDX (Backed Assets) | $71.46 | $226.53 | ×1/3.17 | ×1/3.82 to -20.5% vs CRWD, 30 d |  |
| QQQ | QQQ (Hyperliquid Assets) | $1,099.75 | $629.11 | +74.8% | -13.4% to +77.6% vs wQQQx, 30 d |  |
| SLV | SLV (Hyperliquid Assets) | $34.99 | $38.26 | -8.6% | -37.6% to +23.7% vs SLVon, 30 d |  |
| TQQQ | TQQQX (Backed Assets) | $37.47 | $44.58 | -15.9% | ×1/2.02 to -1.0% vs TQQQon, 30 d |  |
| OPENAI | OPENAI (PreStocks Assets) | $1,121.73 | $1,157.38 | -3.1% | -8.3% to +57.6% vs OPENAI, 30 d |  |
| OPENAI | OPENAI (NA (Derivatives)) | $1,193.04 | $1,157.38 | +3.1% | -36.5% to +9.1% vs OPENAI, 30 d |  |
| FLNC | FLNC (Robinhood) | $5.13 | $3.73 | +37.7% | -9.6% to +44.3% vs FLNCB, 30 d |  |
| LUNR | LUNR (Robinhood) | $12.13 | $9.35 | +29.7% | -17.3% to +33.1% vs LUNRx, 30 d |  |
| SOXX | SOXX (Robinhood) | $129.27 | $130.39 | -0.9% | ×1/3.05 to +4.4% vs SOXX, 21 d |  |

## Different unit, steady over the month (11)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| GOLD | CGO (Comtech Gold) | $115.95 | $3,601.84 | ×1/31.06 | ×1/31.46 to ×1/31.05 vs XAUM, 30 d | grams per troy ounce |
| GOLD | VNXAU (VNX) | $115.88 | $3,601.84 | ×1/31.08 | ×1/31.61 to ×1/30.34 vs XAUM, 30 d | grams per troy ounce |
| SILVER | GRAMS (Token) | $1.37 | $42.41 | ×1/31.04 | ×1/31.18 to ×1/30.81 vs XAG, 30 d | grams per troy ounce |
| SPCX | SPACEX (PreStocks Assets) | $530.38 | $131.97 | ×4.02 | ×3.81 to ×4.16 vs SPCX, 30 d | 4 : 1 share basis |
| SPCX | tSpaceX (Tessera Assets) | $508.03 | $131.97 | ×3.85 | ×3.72 to ×4.21 vs wSPCXx, 30 d | 4 : 1 share basis |
| SNDK | SNDKon (Ondo Assets) | $675.83 | $84.94 | ×7.96 | ×7.88 to ×8.30 vs SNDKB, 30 d | 8 : 1 share basis |
| SNDK | SNDK (Backpack) | $678.40 | $84.94 | ×7.99 | ×7.97 to ×8.03 vs SNDKB, 30 d | 8 : 1 share basis |
| KLAC | KLACon (Ondo Assets) | $1,345.85 | $133.41 | ×10.09 | ×9.81 to ×10.11 vs KLAC, 30 d | 10 : 1 unit basis |
| CRWD | CRWDon (Ondo Assets) | $893.61 | $226.53 | ×3.94 | ×3.95 to ×4.07 vs CRWDB, 30 d | 4 : 1 share basis |
| CVNA | CVNAon (Ondo Assets) | $321.63 | $65.64 | ×4.90 | ×4.95 to ×5.36 vs CVNAx, 11 d | 5 : 1 share basis |
| NOW | NOWon (Ondo Assets) | $448.11 | $90.01 | ×4.98 | ×4.94 to ×5.03 vs rNOW, 30 d | 5 : 1 share basis |

## Divergent (0)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|

## Stale (2)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| AMZN | AMZN (Hyperliquid Assets) | $202.95 | $255.52 | -20.6% | -25.1% to -8.7% vs rAMZN, 30 d |  |
| RGTI | RGTI (Robinhood) | $9.63 | $7.57 | +27.2% | -11.7% to +30.8% vs rRGTI, 30 d |  |

