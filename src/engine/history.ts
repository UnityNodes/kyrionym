import { median, withinTolerance } from "./consensus.ts";
import type { PriceHistory, RatioHistory, Wrapper } from "./types.ts";

export const MIN_HISTORY_DAYS = 10;
export const UNRELIABLE_OFF_DAYS = 3;
export const UNRELIABLE_OWN_JUMPS = 2;

export function isUnreliable(h: RatioHistory): boolean {
  return h.offDays >= UNRELIABLE_OFF_DAYS && h.ownJumps >= UNRELIABLE_OWN_JUMPS;
}

function jumps(closes: readonly number[]): number {
  return closes.slice(1).filter((c, i) => {
    const prev = closes[i] ?? c;
    return prev > 0 && c > 0 && !withinTolerance(c / prev);
  }).length;
}

function againstPeer(wrapper: Wrapper, peer: Wrapper, history: PriceHistory): RatioHistory | null {
  const peerCloses = new Map((history.get(peer.cryptoId) ?? []).map((d) => [d.day, d.close]));
  const ratios = (history.get(wrapper.cryptoId) ?? []).flatMap(({ day, close }) => {
    const ref = peerCloses.get(day);
    return close > 0 && ref !== undefined && ref > 0 ? [close / ref] : [];
  });
  if (ratios.length < MIN_HISTORY_DAYS) return null;
  const usual = median(ratios);
  return {
    days: ratios.length,
    offDays: ratios.filter((r) => !withinTolerance(r / usual)).length,
    ownJumps: jumps((history.get(wrapper.cryptoId) ?? []).map((d) => d.close)),
    min: Math.min(...ratios),
    max: Math.max(...ratios),
    median: usual,
    peerCryptoId: peer.cryptoId,
    peerSymbol: peer.symbol,
  };
}

function steadier(a: RatioHistory, b: RatioHistory): RatioHistory {
  if (a.offDays !== b.offDays) return a.offDays < b.offDays ? a : b;
  if (a.days !== b.days) return a.days > b.days ? a : b;
  return a.max / a.min <= b.max / b.min ? a : b;
}

export function ratioHistory(wrapper: Wrapper, peers: readonly Wrapper[], history: PriceHistory): RatioHistory | null {
  const candidates = peers.filter((p) => p.cryptoId !== wrapper.cryptoId).flatMap((p) => againstPeer(wrapper, p, history) ?? []);
  return candidates.length === 0 ? null : candidates.reduce(steadier);
}
