import { isIPv6 } from "node:net";

export interface RateLimiterOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly now: () => number;
}

export interface RateLimiter {
  readonly allow: (key: string) => boolean;
  readonly size: () => number;
}

const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;
const IPV6_GROUPS = 8;
const PREFIX_GROUPS = 4;

function expandIPv6(address: string): readonly string[] {
  const [head = "", tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = address.includes("::") ? (tail ? tail.split(":") : []) : [];
  const fill = Array.from({ length: IPV6_GROUPS - left.length - right.length }, () => "0");
  return address.includes("::") ? [...left, ...fill, ...right] : left;
}

export function clientBucket(address: string): string {
  const mapped = IPV4_MAPPED.exec(address);
  if (mapped?.[1]) return mapped[1];
  if (!isIPv6(address)) return address;
  const groups = expandIPv6(address.toLowerCase()).slice(0, PREFIX_GROUPS).map((g) => g.replace(/^0+(?=.)/, ""));
  return `${groups.join(":")}::/64`;
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const counts = new Map<string, { readonly window: number; readonly count: number }>();
  let lastWindow = -1;

  return {
    allow: (key) => {
      const window = Math.floor(options.now() / options.windowMs);
      if (window !== lastWindow) {
        for (const [k, v] of counts) if (v.window < window) counts.delete(k);
        lastWindow = window;
      }
      const bucket = clientBucket(key);
      const current = counts.get(bucket);
      const count = current && current.window === window ? current.count : 0;
      if (count >= options.limit) return false;
      counts.set(bucket, { window, count: count + 1 });
      return true;
    },
    size: () => counts.size,
  };
}
