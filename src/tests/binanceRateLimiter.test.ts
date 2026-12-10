import assert from 'node:assert/strict';
import { RateLimiter } from '../utils/RateLimiter';

const limiter = new RateLimiter();
limiter.syncUsed(2250);
const status = limiter.getRateLimitStatus('/fapi/v1/time');
assert.equal(status.used, 2250, 'Binance reported weight must be reflected for every endpoint');
assert.equal(status.isApproachingLimit, true, 'near-limit Binance usage must trigger conservative status');

const throttled = new RateLimiter();
throttled.syncUsed(1000); // 80% of the default 1200 safe budget.
assert.ok((throttled as any).softCooldownUntil > Date.now(), 'soft threshold must start a cooldown');
assert.ok((throttled as any).nextWait('/fapi/v1/time', 1) > 0, 'soft threshold must delay the next request');

const capped = new RateLimiter();
capped.syncUsed(1300);
assert.equal((capped as any).safeWeightLimit, 1200, 'default safe budget must be 1200');
assert.ok((capped as any).nextWait('/fapi/v1/time', 1) > 0, 'safe budget must prevent another request immediately');

const queued = new RateLimiter();
const originalFetch = globalThis.fetch;
let active = 0;
let peak = 0;
globalThis.fetch = async () => {
  active++;
  peak = Math.max(peak, active);
  await new Promise(resolve => setTimeout(resolve, 5));
  active--;
  return new Response('{}', { status: 200 });
};
try {
  await Promise.all([
    queued.fetch('https://fapi.binance.com/fapi/v1/time'),
    queued.fetch('https://fapi.binance.com/fapi/v1/time'),
  ]);
  assert.equal(peak, 1, 'Binance REST calls must be serialized by BinanceRestGate');

  const banned = new RateLimiter();
  globalThis.fetch = async () => new Response('{}', {
    status: 418,
    headers: { 'Retry-After': '120' },
  });
  await banned.fetch('https://fapi.binance.com/fapi/v1/time');
  const quarantine = banned.getQuarantineStatus();
  assert.equal(quarantine.reason, '418');
  assert.ok(quarantine.remainingMs >= 120_000, '418 must honor Retry-After');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('PASS Binance server-reported rate-limit accounting, serialized queue, and 418 quarantine');
