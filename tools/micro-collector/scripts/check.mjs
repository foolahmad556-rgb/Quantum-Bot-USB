// Storage and quality check. Run: npm run check   (reads data/micro, prints per-coin coverage and the 60-good-days gate)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data'), MICRO = path.join(DIR, 'micro');
const MAX_GB = Number(process.env.MAX_GB || 20), MIN_COVER = 0.9, MAX_GAP_S = 120, NEED_DAYS = 60, NEED_COINS = 6;
if (!fs.existsSync(MICRO)) { console.log('No data folder yet:', MICRO); process.exit(0); }
const files = fs.readdirSync(MICRO).filter((f) => /\.jsonl(\.gz)?$/.test(f)).sort(); let bytes = 0; const perDay = new Map();
for (const f of files) {
  const p = path.join(MICRO, f), m = /^(.+)-(\d{4}-\d{2}-\d{2})\.jsonl/.exec(f); if (!m) continue; bytes += fs.statSync(p).size;
  const txt = f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(p)).toString() : fs.readFileSync(p, 'utf8');
  const secs = []; let bad = 0; for (const l of txt.split('\n')) { if (!l) continue; try { const r = JSON.parse(l); if (r.mid > 0) secs.push(Math.floor(r.ts / 1000)); else bad++; } catch { bad++; } }
  const u = [...new Set(secs)].sort((a, b) => a - b); let maxGap = 0; for (let i = 1; i < u.length; i++) maxGap = Math.max(maxGap, u[i] - u[i - 1]);
  const open = !f.endsWith('.gz') && m[2] === new Date().toISOString().slice(0, 10);
  perDay.set(`${m[1]} ${m[2]}`, { sym: m[1], day: m[2], coverage: u.length / 86400, maxGap, bad, open });
}
const days = [...perDay.values()]; const pass = (d) => !d.open && d.coverage >= MIN_COVER && d.maxGap <= MAX_GAP_S;
const bySym = {}; for (const d of days) { (bySym[d.sym] ??= { days: 0, pass: 0, cov: 0 }); const s = bySym[d.sym]; if (!d.open) { s.days++; s.cov += d.coverage; if (pass(d)) s.pass++; } }
console.log(`Storage: ${(bytes / 1e9).toFixed(3)} GB used of ${MAX_GB} GB limit, ${files.length} files`);
const nd = new Set(days.map((d) => d.day)).size; if (nd > 1) console.log(`Average growth about ${(bytes / 1e9 / nd).toFixed(3)} GB per day (so about ${(bytes / 1e9 / nd * 60).toFixed(1)} GB for 60 days)`);
console.log('Coin        finished-days  passing-days  avg-coverage');
for (const [s, v] of Object.entries(bySym)) console.log(s.padEnd(11), String(v.days).padStart(13), String(v.pass).padStart(13), (v.days ? (v.cov / v.days * 100).toFixed(1) : '0') + '%');
const ready = Object.values(bySym).filter((v) => v.pass >= NEED_DAYS).length;
console.log(`Gate: at least ${NEED_DAYS} passing days on at least ${NEED_COINS} of 8 coins. Coins ready: ${ready}. ${ready >= NEED_COINS ? 'DATA GATE MET.' : 'Not yet. Keep collecting. Do not look at strategy results before this.'}`);
const bad = days.filter((d) => !d.open && !pass(d)); if (bad.length) console.log(`Days that failed quality (excluded, not repaired): ${bad.length}. Worst: ` + bad.sort((a, b) => a.coverage - b.coverage).slice(0, 3).map((d) => `${d.sym} ${d.day} ${(d.coverage * 100).toFixed(0)}% gap ${d.maxGap}s`).join('; '));
const ev = path.join(DIR, 'events.log'); if (fs.existsSync(ev)) { const L = fs.readFileSync(ev, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }); const c = (t) => L.filter((x) => x.type === t).length;
  console.log(`Log: ${c('ws_closed')} disconnects, ${c('binance_blocked')} blocked replies, ${c('storage_full_paused')} storage pauses, ${c('write_error')} write errors. Last status: ${JSON.stringify(L.filter((x) => x.type === 'status').pop() ?? 'none yet')}`);
  if (c('binance_blocked')) console.log('WARNING: Binance is refusing this server (HTTP 451/403). Ask the host for another country/location.'); }
