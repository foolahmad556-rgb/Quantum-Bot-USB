// Public-data collector. NO API key, NO account, NO orders. Reads Binance USDT-M futures public streams and writes files.
import path from 'node:path';
import { Aggregator } from './aggregator.mjs';
import { Store } from './storage.mjs';

export const DEFAULT_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT'];
const lv = (a) => a.map(([p, q]) => ({ p: +p, q: +q }));

export class Pipeline {
  constructor(symbols, store) { this.symbols = symbols; this.store = store; this.aggs = new Map(symbols.map((s) => [s, new Aggregator(s)])); this.rows = 0; this.lastMsg = 0; }
  /** One combined-stream frame ({stream, data}). */
  onFrame(m, now = Date.now()) {
    const d = m && m.data; if (!d) return; this.lastMsg = now;
    if (m.stream.endsWith('@aggTrade')) this.aggs.get(d.s)?.onTrade(+d.p, +d.q, !!d.m);
    else if (m.stream.endsWith('@forceOrder')) this.aggs.get(d.o.s)?.onLiquidation(d.o.S, +d.o.ap || +d.o.p, +d.o.q);
    else if (d.b && d.a) this.aggs.get(m.stream.split('@')[0].toUpperCase())?.onDepth(lv(d.b), lv(d.a), now);
  }
  tick(now = Date.now()) { for (const a of this.aggs.values()) { const r = a.tick(now); if (r && this.store.write(r)) this.rows++; } }
}

export function start(env = process.env) {
  const SYMBOLS = (env.SYMBOLS || DEFAULT_SYMBOLS.join(',')).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const DIR = env.DATA_DIR || path.join(process.cwd(), 'data');
  const MAX_GB = Number(env.MAX_GB || 20);
  const WS = env.WS_BASE || 'wss://fstream.binance.com';
  const REST = env.REST_BASE || 'https://fapi.binance.com';
  const store = new Store(DIR, MAX_GB); const pipe = new Pipeline(SYMBOLS, store);
  if (typeof WebSocket === 'undefined') { console.error('This Node.js has no WebSocket. Choose Node.js 22 or newer in the panel.'); process.exit(1); }
  store.event('start', { symbols: SYMBOLS, dir: DIR, maxGb: MAX_GB, node: process.version });

  let backoff = 1000, connectedAt = 0, ws = null, stopping = false;
  const connect = () => {
    const streams = SYMBOLS.flatMap((s) => { const l = s.toLowerCase(); return [`${l}@depth10@100ms`, `${l}@aggTrade`, `${l}@forceOrder`]; });
    ws = new WebSocket(`${WS}/stream?streams=${streams.join('/')}`);
    ws.onopen = () => { connectedAt = Date.now(); backoff = 1000; store.event('ws_connected'); };
    ws.onmessage = (ev) => { try { pipe.onFrame(JSON.parse(String(ev.data))); } catch { /* ignore one bad frame */ } };
    ws.onclose = () => { if (stopping) return; store.event('ws_closed', { upSeconds: connectedAt ? Math.round((Date.now() - connectedAt) / 1000) : 0, retryMs: backoff }); setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 60_000); };
    ws.onerror = () => { try { ws.close(); } catch { /* already closed */ } };
  };
  async function pollOi() {
    let blocked = 0;
    for (const s of SYMBOLS) {
      try {
        const r = await fetch(`${REST}/fapi/v1/openInterest?symbol=${s}`);
        if (r.ok) pipe.aggs.get(s).onOpenInterest(+(await r.json()).openInterest);
        else if (r.status === 451 || r.status === 403) blocked = r.status;
      } catch { /* try again next minute */ }
    }
    if (blocked) store.event('binance_blocked', { status: blocked, hint: 'Binance blocks this server location. Ask the host for a server in another country.' });
  }
  const timers = [setInterval(() => pipe.tick(), 250), setInterval(pollOi, 60_000), setInterval(() => void store.rollover(), 10 * 60_000),
    setInterval(() => { const quiet = pipe.lastMsg ? Math.round((Date.now() - pipe.lastMsg) / 1000) : null; store.event('status', { rows: pipe.rows, usedGb: +(store.bytes / 1e9).toFixed(3), paused: store.paused, secondsSinceLastMessage: quiet }); if (quiet !== null && quiet > 120) { try { ws.close(); } catch { /* reconnect */ } } }, 10 * 60_000)];
  connect(); void pollOi(); void store.rollover();
  const stop = async () => { if (stopping) return; stopping = true; timers.forEach(clearInterval); try { ws.close(); } catch { /* */ } await store.close(); store.event('stopped'); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  return { stop, pipe, store };
}
