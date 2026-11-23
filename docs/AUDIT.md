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
- **CRWDX's CoinMarketCap price disagrees with every venue CoinMarketCap lists for it** (about $212.7 per token against CoinMarketCap's $85 to $90).
- **Share ratios on pre-IPO tokens are approximate.** PreStocks SPACEX carries an on-chain multiplier of 5 and trades about 19% below five listed shares, which reads as a steady x4. Tessera's tSpaceX is a loan participation right, not equity. The audit shows the steady ratio; it cannot read the token's terms.

## Reproduce

```bash
CMC_API_KEY=... pnpm audit:cmc
```

About 225 credits per run (history is about 1 credit per 100 daily closes).

## Snapshot

Generated 2026-11-23T11:22:39.992Z by `pnpm audit:cmc` from live CoinMarketCap data.

Assets with tokens: 915. Wrappers: 1820. Wrappers with 30-day history: 751.

| Verdict | Wrappers |
|---|---|
| NO_PRICE | 902 |
| SAME_UNIT | 524 |
| THIN | 210 |
| NO_PEERS | 164 |
| DIFFERENT_UNIT | 11 |
| STALE | 7 |
| UNRELIABLE_PRICE | 2 |

## CMC average_tokenized_price that matches no wrapper (2)

| Asset | CMC average | Consensus of wrappers | Ratio |
|---|---|---|---|
| KLAC | $1,088.59 | $134.71 | ×8.08 |
| NOW | $385.20 | $90.88 | ×4.24 |

## Issuers with flagged wrappers

| Issuer | Priced wrappers | Different unit | Unreliable price | Divergent | Stale |
|---|---|---|---|---|---|
| Backed Assets | 165 | 0 | 1 | 0 | 2 |
| Backpack | 14 | 1 | 0 | 0 | 0 |
| Comtech Gold | 1 | 1 | 0 | 0 | 0 |
| Hyperliquid Assets | 12 | 0 | 0 | 0 | 3 |
| Ondo Assets | 212 | 5 | 1 | 0 | 0 |
| PreStocks Assets | 2 | 1 | 0 | 0 | 0 |
| Robinhood | 99 | 0 | 0 | 0 | 2 |
| Tessera Assets | 1 | 1 | 0 | 0 | 0 |
| Token | 1 | 1 | 0 | 0 | 0 |
| VNX | 1 | 1 | 0 | 0 | 0 |

## Unreliable CoinMarketCap price (2)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| NFLX | NFLXon (Ondo Assets) | $497.94 | $57.94 | ×8.59 | ×3.53 to ×10.04 vs NFLX, 30 d |  |
| CRWD | CRWDX (Backed Assets) | $89.65 | $207.63 | ×1/2.32 | ×1/3.83 to -20.4% vs CRWDB, 30 d |  |

## Different unit, steady over the month (11)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| GOLD | CGO (Comtech Gold) | $116.16 | $3,608.88 | ×1/31.07 | ×1/31.46 to ×1/31.05 vs XAUM, 30 d | grams per troy ounce |
| GOLD | VNXAU (VNX) | $115.90 | $3,608.88 | ×1/31.14 | ×1/31.61 to ×1/30.34 vs XAUM, 30 d | grams per troy ounce |
| SILVER | GRAMS (Token) | $1.37 | $42.60 | ×1/31.11 | ×1/31.18 to ×1/30.81 vs XAG, 30 d | grams per troy ounce |
| SPCX | SPACEX (PreStocks Assets) | $533.57 | $131.66 | ×4.05 | ×3.81 to ×4.16 vs SPCX, 30 d | 4 : 1 share basis |
| SPCX | tSpaceX (Tessera Assets) | $499.95 | $131.66 | ×3.80 | ×3.72 to ×4.21 vs wSPCXx, 30 d | 4 : 1 share basis |
| SNDK | SNDKon (Ondo Assets) | $679.29 | $84.55 | ×8.03 | ×7.88 to ×8.30 vs SNDKB, 30 d | 8 : 1 share basis |
| SNDK | SNDK (Backpack) | $675.53 | $84.55 | ×7.99 | ×7.97 to ×8.03 vs SNDKB, 30 d | 8 : 1 share basis |
| KLAC | KLACon (Ondo Assets) | $1,370.44 | $134.71 | ×10.17 | ×9.74 to ×10.53 vs KLACx, 30 d | 10 : 1 unit basis |
| CRWD | CRWDon (Ondo Assets) | $847.04 | $207.63 | ×4.08 | ×3.95 to ×4.07 vs CRWDB, 30 d | 4 : 1 share basis |
| CVNA | CVNAon (Ondo Assets) | $321.63 | $65.94 | ×4.88 | ×4.95 to ×5.36 vs CVNAx, 11 d | 5 : 1 share basis |
| NOW | NOWon (Ondo Assets) | $452.00 | $90.88 | ×4.97 | ×4.94 to ×5.03 vs rNOW, 30 d | 5 : 1 share basis |

## Divergent (0)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|

## Stale (7)

| Asset | Wrapper | Price | Consensus | Today | 30-day ratio | Detail |
|---|---|---|---|---|---|---|
| AMZN | AMZN (Hyperliquid Assets) | $202.95 | $256.96 | -21.0% | -25.1% to -8.7% vs rAMZN, 30 d |  |
| MU | wMUx (Backed Assets) | $802.67 | $629.45 | +27.5% | -2.0% to +31.9% vs MUon, 30 d |  |
| TSLA | TSLA (Hyperliquid Assets) | $201.96 | $360.22 | -43.9% | -49.4% to -8.2% vs WTSLAX, 30 d |  |
| SNDK | wSNDKx (Backed Assets) | $1,410.66 | $84.55 | ×16.68 | ×7.84 to ×17.46 vs SNDK, 30 d |  |
| QQQ | QQQ (Hyperliquid Assets) | $1,099.75 | $631.45 | +74.2% | -13.4% to +77.6% vs wQQQx, 30 d |  |
| FLNC | FLNC (Robinhood) | $5.13 | $3.77 | +36.0% | -9.6% to +44.3% vs FLNCB, 30 d |  |
| LUNR | LUNR (Robinhood) | $12.13 | $9.50 | +27.7% | -17.3% to +33.1% vs LUNRx, 30 d |  |

