import type { UnitMatch } from "./types.ts";

const NAMED_TOLERANCE = 0.05;
const SHARE_RATIO_TOLERANCE = 0.02;
const MAX_SHARE_RATIO = 20;

const NAMED_UNITS: readonly { readonly factor: number; readonly label: string }[] = [
  { factor: 31.1035, label: "grams per troy ounce" },
  { factor: 32.1507, label: "troy ounces per kilogram" },
  { factor: 28.3495, label: "grams per avoirdupois ounce" },
  { factor: 10, label: "10 : 1 unit basis" },
  { factor: 100, label: "100 : 1 unit basis" },
  { factor: 1000, label: "1000 : 1 unit basis" },
];

const SHARE_RATIOS: readonly number[] = Array.from({ length: MAX_SHARE_RATIO - 1 }, (_, i) => i + 2).filter(
  (n) => !NAMED_UNITS.some((u) => u.factor === n),
);

function magnitude(ratio: number): number {
  return ratio >= 1 ? ratio : 1 / ratio;
}

function distance(value: number, target: number): number {
  return Math.abs(value / target - 1);
}

function closest<T>(items: readonly T[], factorOf: (item: T) => number, size: number, tolerance: number): T | null {
  return items
    .filter((item) => distance(size, factorOf(item)) <= tolerance)
    .reduce<T | null>((best, item) => (best === null || distance(size, factorOf(item)) < distance(size, factorOf(best)) ? item : best), null);
}

export function matchNamedUnit(ratio: number): UnitMatch | null {
  const unit = closest(NAMED_UNITS, (u) => u.factor, magnitude(ratio), NAMED_TOLERANCE);
  return unit ? { kind: "named", factor: unit.factor, label: unit.label } : null;
}

export function matchShareRatio(ratio: number): UnitMatch | null {
  const factor = closest(SHARE_RATIOS, (n) => n, magnitude(ratio), SHARE_RATIO_TOLERANCE);
  return factor === null ? null : { kind: "share_ratio", factor, label: `${factor} : 1 share basis` };
}
