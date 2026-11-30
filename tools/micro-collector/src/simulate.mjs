// Offline self-run: pushes synthetic Binance frames through the real pipeline for SIM_SECONDS seconds. No network.
import path from 'node:path';
import { Pipeline, DEFAULT_SYMBOLS } from './collector.mjs';
import { Store } from './storage.mjs';
export async function run(env = process.env) {
  const dir = env.DATA_DIR || path.join(process.cwd(), 'data'); const secs = Number(env.SIM_SECONDS || 8);
  const store = new Store(dir, Number(env.MAX_GB || 20)); const pipe = new Pipeline(DEFAULT_SYMBOLS, store); store.event('simulate_start', { secs });
  const px = Object.fromEntries(DEFAULT_SYMBOLS.map((s, i) => [s, 100 * (i + 1)])); const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) {
    const now = Date.now();
    for (const s of DEFAULT_SYMBOLS) {
      px[s] *= 1 + (Math.random() - 0.5) * 0.0004; const p = px[s];
      pipe.onFrame({ stream: `${s.toLowerCase()}@depth10@100ms`, data: { b: Array.from({ length: 10 }, (_, k) => [String(p - 0.01 * (k + 1)), String(1 + Math.random())]), a: Array.from({ length: 10 }, (_, k) => [String(p + 0.01 * (k + 1)), String(1 + Math.random())]) } }, now);
      pipe.onFrame({ stream: `${s.toLowerCase()}@aggTrade`, data: { s, p: String(p), q: '0.5', m: Math.random() < 0.5 } }, now);
      if (Math.random() < 0.01) pipe.onFrame({ stream: `${s.toLowerCase()}@forceOrder`, data: { o: { s, S: 'SELL', ap: String(p), q: '2' } } }, now);
      pipe.aggs.get(s).onOpenInterest(1e6);
    }
    pipe.tick(now); await new Promise((r) => setTimeout(r, 100));
  }
  await store.rollover(); await store.close(); store.event('simulate_done', { rows: pipe.rows }); process.exit(0);
}
