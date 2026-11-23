import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clientBucket, createRateLimiter } from "../src/app/rate-limit.ts";

describe("createRateLimiter", () => {
  it("allows up to the limit per key and window, then refuses", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => 0 });
    assert.equal(limiter.allow("a"), true);
    assert.equal(limiter.allow("a"), true);
    assert.equal(limiter.allow("a"), false);
    assert.equal(limiter.allow("b"), true);
  });

  it("opens again in the next window", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
    assert.equal(limiter.allow("a"), true);
    assert.equal(limiter.allow("a"), false);
    t = 1000;
    assert.equal(limiter.allow("a"), true);
  });

  it("forgets keys from past windows", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, now: () => t });
    limiter.allow("a");
    limiter.allow("b");
    t = 5000;
    limiter.allow("c");
    assert.equal(limiter.size(), 1);
  });
});

describe("clientBucket", () => {
  it("groups an IPv6 /64 into one bucket", () => {
    assert.equal(clientBucket("2001:db8:1:2:aaaa::1"), clientBucket("2001:db8:1:2:ffff:ffff:ffff:ffff"));
    assert.notEqual(clientBucket("2001:db8:1:2::1"), clientBucket("2001:db8:1:3::1"));
  });

  it("expands compressed IPv6 before taking the prefix", () => {
    assert.equal(clientBucket("2001:db8::1"), "2001:db8:0:0::/64");
  });

  it("keeps IPv4 and IPv4-mapped addresses whole", () => {
    assert.equal(clientBucket("203.0.113.9"), "203.0.113.9");
    assert.equal(clientBucket("::ffff:203.0.113.9"), "203.0.113.9");
  });
});
