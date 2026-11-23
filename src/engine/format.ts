const CENTS = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SUB_DOLLAR = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumSignificantDigits: 4 });
const PERCENT_RANGE = { min: 0.5, max: 2 } as const;

export function formatUsd(value: number): string {
  return value === 0 || Math.abs(value) >= 1 ? CENTS.format(value) : SUB_DOLLAR.format(value);
}

export function formatRatio(ratio: number): string {
  if (ratio >= PERCENT_RANGE.min && ratio <= PERCENT_RANGE.max) {
    const percent = ((ratio - 1) * 100).toFixed(1);
    if (Number(percent) === 0) return "0.0%";
    return percent.startsWith("-") ? `${percent}%` : `+${percent}%`;
  }
  return ratio > 1 ? `×${ratio.toFixed(2)}` : `×1/${(1 / ratio).toFixed(2)}`;
}
