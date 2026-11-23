# Audit of CoinMarketCap RWA wrapper prices

Kyrionym compares every tokenized wrapper of an asset with the other wrappers of the same asset, today and over the last 30 days. This file is the full-universe run of that check: every place where the CoinMarketCap data, read naively, would tell a holder something wrong about what they hold.

## Method

- **Data**: `/v5/real-world-assets/map` (every asset with tokens), `/v5/real-world-assets/quotes/latest` (each wrapper's price, volume and issuer), `/v2/cryptocurrency/ohlcv/historical` (30 daily closes per wrapper), `/v5/real-world-assets/issuers/list`.
- **Consensus**: the price level that most priced wrappers of the asset agree on within 25% (ties go to 24h volume). The API has no price for the underlying itself, so wrappers are compared with each other.
- **History**: each wrapper's daily close is divided by the close of every other consensus wrapper. The steadiest pair is kept, and the evidence names it.
- **Different unit**: the wrapper sits away from the consensus, its ratio to the steadiest peer was more than 25% off its usual level on fewer than 3 of the days with data (at least 10), and that usual level matches a unit factor (31.1035 grams per troy ounce, 32.1507 troy ounces per kilogram, 28.3495 grams per avoirdupois ounce, 10, 100, 1000, or a whole share ratio from 2 to 20). This is information, not a fault: where the ratio held, CoinMarketCap prices the token per token and the value of a holding stands. A wrapper with under 10 days of history is judged on today's ratio alone, and its evidence row then carries no history clause.
- **Unreliable price**: the wrapper is off the consensus today, and even against the steadiest peer its ratio was more than 25% off its usual level on 3 or more days, and its own daily close jumped by more than 25% from one day to the next at least twice. A wrapper that agrees with the others today but had such days stays same unit, with those days named in its evidence. When the ratio holds one level on weekdays and another on weekends, the evidence names both. The second condition keeps the blame on the wrapper that moves: a steady wrapper whose only peer is the noisy one is judged on today's ratio instead, and a price that simply stopped moving is called stale.
- **Stale / divergent**: away from the consensus with no explained unit; stale when it does not trade, divergent when it does.
- **Peers**: among equally steady peers, one that trades is preferred over one that does not, and the evidence names the peer with its issuer.

## What this does not claim

- Why a wrapper is on a different basis. A steady 10 : 1 ratio is consistent with a token that represents ten shares, or with a corporate action the wrapper has not followed; the API does not say which.
- That an unreliable price is wrong on any given day. It says the price moved between levels that no unit explains, so a value computed from it cannot be trusted.

## Checked against the issuers (23 Nov 2026)

Each flagged wrapper was checked against what the issuer says one token is, the stock split filings, and the token contracts where they expose a multiplier:

- **Gram tokens are right.** CGO, VNXAU and GRAMS are one gram each; their CoinMarketCap prices match spot per gram within 0.1%.
- **Ondo tokens kept their share count through splits.** KLACon is 10.0366 KLA shares (KLA split 10 for 1 on 11 Jun 2026), SNDKon 8 (SanDisk 8 for 1, 20 Nov 2026), NOWon 5 (ServiceNow 5 for 1, 17 Dec 2025), CRWDon 4, CVNAon 5. CoinMarketCap prices them per token, so a holding's value is right.
- **NFLXon is 10 Netflix shares, and its CoinMarketCap price is not.** CoinMarketCap mixes venues that quote one share (about $57.8) with venues that quote ten (about $577). In the 30 days to 22 Nov the ratio sat near 10 on every Saturday and Sunday and near 4 on weekdays.
- **CRWDX's CoinMarketCap price disagrees with every venue CoinMarketCap lists for it** (about $212.7 per token against CoinMarketCap's $85 to $93).
- **Share ratios on pre-IPO tokens are approximate.** PreStocks SPACEX carries an on-chain multiplier of 5 and trades about 19% below five listed shares, which reads as a steady x4. Tessera's tSpaceX is a loan participation right, not equity. The audit shows the steady ratio; it cannot read the token's terms.

## Reproduce

```bash
CMC_API_KEY=... pnpm audit:cmc
```

About 225 credits per run (history is about 1 credit per 100 daily closes).

## Snapshot

Generated 2026-11-23T13:38:42.438Z by `pnpm audit:cmc` from live CoinMarketCap data.

Assets with tokens: 915. Wrappers: 1820. Wrappers with 30-day history: 751.

| Verdict | Wrappers |
|---|---|
| NO_PRICE | 902 |
| SAME_UNIT | 535 |
| THIN | 198 |
| NO_PEERS | 164 |
| DIFFERENT_UNIT | 11 |
| STALE | 8 |
| UNRELIABLE_PRICE | 2 |

## CMC average_tokenized_price that matches no wrapper (2)

| Asset | CMC average | Consensus of wrappers | Ratio |
|---|---|---|---|
| KLAC | $1,074.75 | $134.38 | ×8.00 |
| NOW | $385.51 | $90.18 | ×4.28 |

## Issuers with flagged wrappers

| Issuer | Priced wrappers | Different unit | Unreliable price | Divergent | Stale |
|---|---|---|---|---|---|
| Backed Assets | 165 | 0 | 1 | 0 | 2 |
| Backpack | 14 | 1 | 0 | 0 | 0 |
| Comtech Gold | 1 | 1 | 0 | 0 | 0 |
| Hyperliquid Assets | 12 | 0 | 0 | 0 | 3 |
| Ondo Assets | 212 | 5 | 1 | 0 | 0 |
| PreStocks Assets | 2 | 1 | 0 | 0 | 0 |
| Robinhood | 99 | 0 | 0 | 0 | 3 |
| Tessera Assets | 1 | 1 | 0 | 0 | 0 |
| Token | 1 | 1 | 0 | 0 | 0 |
| VNX | 1 | 1 | 0 | 0 | 0 |

## Unreliable CoinMarketCap price (2)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| NFLX | NFLXon (Ondo Assets) | $451.79 | $57.87 | ×7.81 | ×3.53 to ×10.04 vs NFLX, 30 d |  |
| CRWD | CRWDX (Backed Assets) | $93.21 | $211.59 | ×1/2.27 | ×1/3.83 to -20.4% vs CRWDB, 30 d |  |

## Different unit, steady over the month (11)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| GOLD | CGO (Comtech Gold) | $116.31 | $3,610.78 | ×1/31.05 | ×1/31.46 to ×1/31.05 vs XAUM, 30 d | grams per troy ounce |
| GOLD | VNXAU (VNX) | $115.91 | $3,610.78 | ×1/31.15 | ×1/31.61 to ×1/30.34 vs XAUM, 30 d | grams per troy ounce |
| SILVER | GRAMS (Token) | $1.36 | $42.38 | ×1/31.11 | ×1/31.18 to ×1/30.81 vs XAG, 30 d | grams per troy ounce |
| SPCX | SPACEX (PreStocks Assets) | $530.20 | $131.48 | ×4.03 | ×3.81 to ×4.16 vs SPCX, 30 d | 4 : 1 share basis |
| SPCX | tSpaceX (Tessera Assets) | $503.68 | $131.48 | ×3.83 | ×3.72 to ×4.21 vs wSPCXx, 30 d | 4 : 1 share basis |
| SNDK | SNDKon (Ondo Assets) | $668.91 | $83.86 | ×7.98 | ×7.88 to ×8.30 vs SNDKB, 30 d | 8 : 1 share basis |
| SNDK | SNDK (Backpack) | $669.18 | $83.86 | ×7.98 | ×7.97 to ×8.03 vs SNDKB, 30 d | 8 : 1 share basis |
| KLAC | KLACon (Ondo Assets) | $1,354.76 | $134.38 | ×10.08 | ×9.74 to ×10.53 vs KLACx, 30 d | 10 : 1 unit basis |
| CRWD | CRWDon (Ondo Assets) | $847.74 | $211.59 | ×4.01 | ×3.95 to ×4.07 vs CRWDB, 30 d | 4 : 1 share basis |
| CVNA | CVNAon (Ondo Assets) | $321.63 | $66.04 | ×4.87 | ×4.95 to ×5.36 vs CVNAx, 11 d | 5 : 1 share basis |
| NOW | NOWon (Ondo Assets) | $450.36 | $90.18 | ×4.99 | ×4.94 to ×5.03 vs rNOW, 30 d | 5 : 1 share basis |

## Divergent (0)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|

## Stale (8)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| AMZN | AMZN (Hyperliquid Assets) | $202.95 | $254.52 | -20.3% | -25.1% to -8.7% vs rAMZN, 30 d |  |
| MU | wMUx (Backed Assets) | $802.67 | $626.55 | +28.1% | -2.0% to +31.9% vs MUon, 30 d |  |
| TSLA | TSLA (Hyperliquid Assets) | $201.96 | $362.39 | -44.3% | -49.4% to -8.2% vs WTSLAX, 30 d |  |
| SNDK | wSNDKx (Backed Assets) | $1,410.66 | $83.86 | ×16.82 | ×7.84 to ×17.46 vs SNDK, 30 d |  |
| QQQ | QQQ (Hyperliquid Assets) | $1,099.75 | $630.42 | +74.4% | -13.4% to +77.6% vs wQQQx, 30 d |  |
| RGTI | RGTI (Robinhood) | $9.63 | $7.67 | +25.6% | -11.7% to +30.8% vs rRGTI, 30 d |  |
| FLNC | FLNC (Robinhood) | $5.13 | $3.72 | +37.9% | -9.6% to +44.3% vs FLNCB, 30 d |  |
| LUNR | LUNR (Robinhood) | $12.13 | $9.53 | +27.2% | -17.3% to +33.1% vs LUNRx, 30 d |  |

