import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';

/** Appends rows to data/micro/<SYM>-<YYYY-MM-DD>.jsonl. Finished days are gzipped. Never deletes data. */
export class Store {
  constructor(dir, maxGb) { this.dir = dir; this.micro = path.join(dir, 'micro'); this.maxBytes = maxGb * 1e9; this.streams = new Map(); this.paused = false; this.bytes = 0; this.lastSizeCheck = 0; fs.mkdirSync(this.micro, { recursive: true }); this.events = path.join(dir, 'events.log'); }
  event(type, extra = {}) {
    const line = JSON.stringify({ t: new Date().toISOString(), type, ...extra }) + '\n';
    try { if (fs.existsSync(this.events) && fs.statSync(this.events).size > 5e6) fs.renameSync(this.events, this.events + '.1'); fs.appendFileSync(this.events, line); } catch { /* logging must never stop the collector */ }
    console.log(line.trim());
  }
  usedBytes() { let b = 0; for (const f of fs.readdirSync(this.micro)) { try { b += fs.statSync(path.join(this.micro, f)).size; } catch { /* file moved */ } } return b; }
  write(row) {
    const now = Date.now();
    if (now - this.lastSizeCheck > 60_000) {
      this.lastSizeCheck = now; this.bytes = this.usedBytes();
      const was = this.paused; this.paused = this.bytes >= this.maxBytes;
      if (this.paused && !was) this.event('storage_full_paused', { usedGb: +(this.bytes / 1e9).toFixed(2), maxGb: this.maxBytes / 1e9 });
      if (!this.paused && was) this.event('storage_resumed');
      else if (!this.paused && this.bytes > this.maxBytes * 0.8) this.event('storage_over_80_percent', { usedGb: +(this.bytes / 1e9).toFixed(2) });
    }
    if (this.paused) return false;
    const day = new Date(row.ts).toISOString().slice(0, 10), key = `${row.sym}-${day}`;
    let st = this.streams.get(key);
    if (!st) { st = fs.createWriteStream(path.join(this.micro, key + '.jsonl'), { flags: 'a' }); st.on('error', (e) => this.event('write_error', { msg: e.message })); this.streams.set(key, st); }
    st.write(JSON.stringify(row) + '\n'); return true;
  }
  /** Close and gzip every day file older than today (UTC). Safe to call any time. */
  async rollover() {
    const today = new Date().toISOString().slice(0, 10);
    for (const [key, st] of [...this.streams]) if (!key.endsWith(today)) { await new Promise((r) => st.end(r)); this.streams.delete(key); }
    for (const f of fs.readdirSync(this.micro)) {
      const m = /^(.+)-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f); if (!m || m[2] >= today || this.streams.has(`${m[1]}-${m[2]}`)) continue;
      const src = path.join(this.micro, f), dst = src + '.gz';
      try { await pipeline(fs.createReadStream(src), zlib.createGzip({ level: 6 }), fs.createWriteStream(dst + '.tmp')); fs.renameSync(dst + '.tmp', dst); fs.unlinkSync(src); }
      catch (e) { this.event('gzip_failed', { file: f, msg: e.message }); try { fs.unlinkSync(dst + '.tmp'); } catch { /* none */ } }
    }
  }
  async close() { for (const st of this.streams.values()) await new Promise((r) => st.end(r)); this.streams.clear(); }
}
