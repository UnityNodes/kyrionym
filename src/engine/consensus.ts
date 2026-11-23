import type { Consensus, Wrapper } from "./types.ts";

export const SAME_UNIT_TOLERANCE = 0.25;
const MAX_SETTLE_STEPS = 10;

export type PricedWrapper = Wrapper & { readonly price: number };

export function hasPrice(wrapper: Wrapper): wrapper is PricedWrapper {
  return typeof wrapper.price === "number" && Number.isFinite(wrapper.price) && wrapper.price > 0;
}

export function withinTolerance(ratio: number): boolean {
  const size = ratio >= 1 ? ratio : 1 / ratio;
  return size <= 1 + SAME_UNIT_TOLERANCE;
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? Number.NaN;
  const lower = sorted[mid - 1] ?? upper;
  return sorted.length % 2 === 1 ? upper : (lower + upper) / 2;
}

interface Level {
  readonly members: readonly PricedWrapper[];
  readonly price: number;
  readonly volume: number;
  readonly marketCap: number;
}

function total(values: readonly (number | null)[]): number {
  return values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
}

function membersAround(price: number, priced: readonly PricedWrapper[]): readonly PricedWrapper[] {
  return priced.filter((w) => withinTolerance(w.price / price));
}

function sameMembers(a: readonly PricedWrapper[], b: readonly PricedWrapper[]): boolean {
  return a.length === b.length && a.every((w) => b.includes(w));
}

function settle(price: number, priced: readonly PricedWrapper[], steps: number): readonly PricedWrapper[] {
  const members = membersAround(price, priced);
  const next = median(members.map((w) => w.price));
  if (steps === 0 || sameMembers(members, membersAround(next, priced))) return members;
  return settle(next, priced, steps - 1);
}

function levelAround(center: number, priced: readonly PricedWrapper[]): Level {
  const members = settle(center, priced, MAX_SETTLE_STEPS);
  return {
    members,
    price: median(members.map((w) => w.price)),
    volume: total(members.map((w) => w.volume24h)),
    marketCap: total(members.map((w) => w.marketCap)),
  };
}

function compareLevels(a: Level, b: Level): number {
  return b.members.length - a.members.length || b.volume - a.volume || b.marketCap - a.marketCap;
}

function distinctLevels(priced: readonly PricedWrapper[]): readonly Level[] {
  const levels = priced.map((w) => levelAround(w.price, priced));
  return levels.filter((level, i) => levels.findIndex((other) => sameMembers(other.members, level.members)) === i);
}

export function findConsensus(priced: readonly PricedWrapper[]): Consensus | null {
  if (priced.length < 2) return null;
  const ranked = [...distinctLevels(priced)].sort(compareLevels);
  const [top, ...rest] = ranked;
  if (!top) return null;
  const rivals = rest.filter((level) => !withinTolerance(level.price / top.price));
  const base = { price: top.price, agreeing: top.members.length, priced: priced.length };
  if (top.members.length >= 2) {
    const tied = rivals.some((level) => compareLevels(top, level) === 0);
    return tied ? null : { ...base, basis: "agreement" };
  }
  const onlyTraded = top.volume > 0 && rivals.every((level) => level.volume === 0);
  return onlyTraded ? { ...base, basis: "only_traded" } : null;
}
