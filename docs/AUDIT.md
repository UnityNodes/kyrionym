# Audit of CoinMarketCap RWA wrapper prices

Kyrionym compares every tokenized wrapper of an asset with the other wrappers of the same asset, today and over the last 30 days. This file is the full-universe run of that check: every place where the CoinMarketCap data, read naively, would tell a holder something wrong about what they hold.

## Method

- **Data**: `/v5/real-world-assets/map` (every asset with tokens), `/v5/real-world-assets/quotes/latest` (each wrapper's price, volume and issuer), `/v2/cryptocurrency/ohlcv/historical` (30 daily closes per wrapper), `/v5/real-world-assets/issuers/list`.
- **Consensus**: the price level that most priced wrappers of the asset agree on within 25% (ties go to 24h volume). The API has no price for the underlying itself, so wrappers are compared with each other.
- **History**: each wrapper's daily close is divided by the close of every other consensus wrapper. The steadiest pair is kept, and the evidence names it.
- **Different unit**: the wrapper sits away from the consensus, its ratio to the steadiest peer was more than 25% off its usual level on fewer than 3 of the days with data (at least 10), and that usual level matches a unit factor (31.1035 grams per troy ounce, 10, 100, 1000, or a whole share ratio from 2 to 20). A wrapper with under 10 days of history is judged on today's ratio alone, and its evidence row then carries no history clause.
- **Unreliable price**: even against the steadiest peer, the wrapper's ratio was more than 25% off its usual level on 3 or more days, and the wrapper's own daily close jumped by more than 25% from one day to the next at least twice. The second condition keeps the blame on the wrapper that moves: a steady wrapper whose only peer is the noisy one is judged on today's ratio instead, and a price that simply stopped moving is called stale.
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

Generated 2026-11-23T08:46:26.848Z by `pnpm audit:cmc` from live CoinMarketCap data.

Assets with tokens: 915. Wrappers: 1814. Wrappers with 30-day history: 751.

| Verdict | Wrappers |
|---|---|
| NO_PRICE | 897 |
| SAME_UNIT | 519 |
| THIN | 208 |
| NO_PEERS | 164 |
| DIFFERENT_UNIT | 11 |
| STALE | 8 |
| UNRELIABLE_PRICE | 7 |

## CMC average_tokenized_price that matches no wrapper (2)

| Asset | CMC average | Consensus of wrappers | Ratio |
|---|---|---|---|
| KLAC | $1,139.77 | $133.41 | ×8.54 |
| NOW | $378.16 | $90.06 | ×4.20 |

## Issuers with flagged wrappers

| Issuer | Priced wrappers | Different unit | Unreliable price | Divergent | Stale |
|---|---|---|---|---|---|
| Backed Assets | 165 | 0 | 2 | 0 | 2 |
| Backpack | 14 | 1 | 0 | 0 | 0 |
| Comtech Gold | 1 | 1 | 0 | 0 | 0 |
| Hyperliquid Assets | 12 | 0 | 2 | 0 | 3 |
| Kinesis Assets | 1 | 0 | 1 | 0 | 0 |
| Ondo Assets | 212 | 5 | 1 | 0 | 0 |
| PreStocks Assets | 2 | 1 | 0 | 0 | 0 |
| Robinhood | 99 | 0 | 1 | 0 | 3 |
| Tessera Assets | 1 | 1 | 0 | 0 | 0 |
| Token | 1 | 1 | 0 | 0 | 0 |
| VNX | 1 | 1 | 0 | 0 | 0 |

## Unreliable CoinMarketCap price (7)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| SILVER | KAG (Kinesis Assets) | $42.83 | $42.53 | +0.7% | ×1/5.14 to +1.8% vs XAG, 30 d |  |
| MSFT | MSFT (Hyperliquid Assets) | $489.97 | $497.59 | -1.5% | -15.0% to +85.9% vs rMSFT, 30 d |  |
| NFLX | NFLXon (Ondo Assets) | $523.70 | $57.46 | ×9.11 | ×3.53 to ×10.04 vs NFLX, 30 d |  |
| QBTS | QBTS (Robinhood) | $6.48 | $6.93 | -6.4% | -27.2% to +60.3% vs QBTSon, 30 d |  |
| CRWD | CRWDX (Backed Assets) | $71.43 | $227.21 | ×1/3.18 | ×1/3.82 to -20.5% vs CRWD, 30 d |  |
| SLV | SLV (Hyperliquid Assets) | $34.99 | $38.33 | -8.7% | -37.6% to +23.7% vs SLVon, 30 d |  |
| TQQQ | TQQQX (Backed Assets) | $37.62 | $44.62 | -15.7% | ×1/2.02 to -1.0% vs TQQQon, 30 d |  |

## Different unit, steady over the month (11)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| GOLD | CGO (Comtech Gold) | $116.02 | $3,600.60 | ×1/31.03 | ×1/31.46 to ×1/31.05 vs XAUM, 30 d | grams per troy ounce |
| GOLD | VNXAU (VNX) | $115.89 | $3,600.60 | ×1/31.07 | ×1/31.61 to ×1/30.34 vs XAUM, 30 d | grams per troy ounce |
| SILVER | GRAMS (Token) | $1.37 | $42.53 | ×1/31.05 | ×1/31.18 to ×1/30.81 vs XAG, 30 d | grams per troy ounce |
| SPCX | SPACEX (PreStocks Assets) | $530.38 | $131.99 | ×4.02 | ×3.81 to ×4.16 vs SPCX, 30 d | 4 : 1 share basis |
| SPCX | tSpaceX (Tessera Assets) | $512.21 | $131.99 | ×3.88 | ×3.72 to ×4.21 vs wSPCXx, 30 d | 4 : 1 share basis |
| SNDK | SNDKon (Ondo Assets) | $675.81 | $85.09 | ×7.94 | ×7.88 to ×8.30 vs SNDKB, 30 d | 8 : 1 share basis |
| SNDK | SNDK (Backpack) | $680.89 | $85.09 | ×8.00 | ×7.97 to ×8.03 vs SNDKB, 30 d | 8 : 1 share basis |
| KLAC | KLACon (Ondo Assets) | $1,345.85 | $133.41 | ×10.09 | ×9.81 to ×10.11 vs KLAC, 30 d | 10 : 1 unit basis |
| CRWD | CRWDon (Ondo Assets) | $893.61 | $227.21 | ×3.93 | ×3.95 to ×4.07 vs CRWDB, 30 d | 4 : 1 share basis |
| CVNA | CVNAon (Ondo Assets) | $321.63 | $65.64 | ×4.90 | ×4.70 to ×5.73 vs CVNA, 30 d | 5 : 1 share basis |
| NOW | NOWon (Ondo Assets) | $448.17 | $90.06 | ×4.98 | ×4.94 to ×5.03 vs rNOW, 30 d | 5 : 1 share basis |

## Divergent (0)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|

## Stale (8)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| AMZN | AMZN (Hyperliquid Assets) | $202.95 | $255.56 | -20.6% | -25.1% to -8.7% vs rAMZN, 30 d |  |
| MU | wMUx (Backed Assets) | $802.67 | $637.44 | +25.9% | -2.0% to +31.9% vs MUon, 30 d |  |
| TSLA | TSLA (Hyperliquid Assets) | $201.96 | $361.47 | -44.1% | -49.4% to -8.2% vs WTSLAX, 30 d |  |
| SNDK | wSNDKx (Backed Assets) | $1,414.95 | $85.09 | ×16.63 | ×7.84 to ×17.46 vs SNDK, 30 d |  |
| QQQ | QQQ (Hyperliquid Assets) | $1,099.75 | $630.13 | +74.5% | -13.4% to +77.6% vs wQQQx, 30 d |  |
| RGTI | RGTI (Robinhood) | $9.63 | $7.60 | +26.8% | -11.7% to +30.8% vs rRGTI, 30 d |  |
| FLNC | FLNC (Robinhood) | $5.13 | $3.73 | +37.6% | -9.6% to +44.3% vs FLNCB, 30 d |  |
| LUNR | LUNR (Robinhood) | $12.13 | $9.35 | +29.7% | -17.3% to +33.1% vs LUNRx, 30 d |  |

