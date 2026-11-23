import { median, withinTolerance } from "./consensus.ts";
import type { PriceHistory, RatioHistory, WeekendSplit, Wrapper } from "./types.ts";

export const MIN_HISTORY_DAYS = 10;
export const UNRELIABLE_OFF_DAYS = 3;
export const UNRELIABLE_OWN_JUMPS = 2;
const MIN_GROUP_DAYS = 3;
const MAX_GROUP_OFF_DAYS = 2;

interface DayRatio {
  readonly day: string;
  readonly ratio: number;
}

export function isUnreliable(h: RatioHistory): boolean {
  return h.offDays >= UNRELIABLE_OFF_DAYS && h.ownJumps >= UNRELIABLE_OWN_JUMPS;
}

function jumps(closes: readonly number[]): number {
  return closes.slice(1).filter((c, i) => {
    const prev = closes[i] ?? c;
    return prev > 0 && c > 0 && !withinTolerance(c / prev);
  }).length;
}

function offCount(ratios: readonly number[], usual: number): number {
  return ratios.filter((r) => !withinTolerance(r / usual)).length;
}

function isWeekend(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function weekendSplit(rows: readonly DayRatio[]): WeekendSplit | null {
  const weekend = rows.filter((r) => isWeekend(r.day)).map((r) => r.ratio);
  const weekday = rows.filter((r) => !isWeekend(r.day)).map((r) => r.ratio);
  if (weekend.length < MIN_GROUP_DAYS || weekday.length < MIN_GROUP_DAYS) return null;
  const we = median(weekend);
  const wd = median(weekday);
  if (withinTolerance(we / wd)) return null;
  if (offCount(weekend, we) > MAX_GROUP_OFF_DAYS || offCount(weekday, wd) > MAX_GROUP_OFF_DAYS) return null;
  return { weekday: wd, weekend: we };
}

function againstPeer(wrapper: Wrapper, peer: Wrapper, history: PriceHistory): RatioHistory | null {
  const peerCloses = new Map((history.get(peer.cryptoId) ?? []).map((d) => [d.day, d.close]));
  const rows = (history.get(wrapper.cryptoId) ?? []).flatMap(({ day, close }) => {
    const ref = peerCloses.get(day);
    return close > 0 && ref !== undefined && ref > 0 ? [{ day, ratio: close / ref }] : [];
  });
  if (rows.length < MIN_HISTORY_DAYS) return null;
  const ratios = rows.map((r) => r.ratio);
  const usual = median(ratios);
  return {
    days: ratios.length,
    offDays: offCount(ratios, usual),
    ownJumps: jumps((history.get(wrapper.cryptoId) ?? []).map((d) => d.close)),
    min: Math.min(...ratios),
    max: Math.max(...ratios),
    median: usual,
    peerCryptoId: peer.cryptoId,
    peerSymbol: peer.symbol,
    peerIssuer: peer.issuer,
    peerTraded: peer.volume24h !== null && peer.volume24h > 0,
    weekend: weekendSplit(rows),
  };
}

function steadier(a: RatioHistory, b: RatioHistory): RatioHistory {
  if (a.offDays !== b.offDays) return a.offDays < b.offDays ? a : b;
  if (a.peerTraded !== b.peerTraded) return a.peerTraded ? a : b;
  if (a.days !== b.days) return a.days > b.days ? a : b;
  return a.max / a.min <= b.max / b.min ? a : b;
}

export function ratioHistory(wrapper: Wrapper, peers: readonly Wrapper[], history: PriceHistory): RatioHistory | null {
  const candidates = peers.filter((p) => p.cryptoId !== wrapper.cryptoId).flatMap((p) => againstPeer(wrapper, p, history) ?? []);
  return candidates.length === 0 ? null : candidates.reduce(steadier);
}
