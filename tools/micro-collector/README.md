# Quantum micro collector (collector only)

Saves one row per second per coin of PUBLIC Binance futures data: order book (top 10 levels, imbalance, depth, spread), trade flow (buy and sell volume), liquidations and open interest. 8 coins: BTC, ETH, SOL, BNB, XRP, DOGE, ADA, LINK.
NO API key, NO account, NO orders, no dependencies (nothing to install). Do not look at strategy results before 60 good days exist.

## Start command
`node src/index.mjs`   (or `npm start`). Needs Node.js 22 or newer. Run it from this folder (tools/micro-collector).

## Botkeep panel steps
1. Create a server: Node.js, version 22 or newer. Source: GitHub (this repo, branch master after the PR is merged) or ZIP of this folder. package.json must be at the root of what Botkeep runs: if it syncs the whole repo, set the working folder or start command to `node tools/micro-collector/src/index.mjs` with DATA_DIR set (see below).
2. Start command: `node src/index.mjs`  (whole-repo sync: `node tools/micro-collector/src/index.mjs`)
3. Environment (optional): `MAX_GB=20` (collection pauses at this size, nothing is deleted), `DATA_DIR=...`, `SYMBOLS=...` (default 8 coins).
4. Start it and open Console. Expect `start`, then `ws_connected`. If you see `binance_blocked` (HTTP 451/403), Binance blocks this server location: ask Botkeep for a server in another country.
5. Keep it running 24/7. Restarting is safe; files continue.

## Data
`data/micro/COIN-YYYY-MM-DD.jsonl` (today), older days become `.jsonl.gz` automatically. `data/events.log` records starts, disconnects, blocks, storage warnings. Never delete files in data/ during the test. Download a copy every week or two.

## Storage and quality check
`npm run check` prints storage used, growth per day, per-coin passing days (90% of seconds present, no gap over 120 s), the disconnect log, and whether the 60-good-days gate is met. Size estimate (unverified): about 25 MB per coin-day raw, 3 to 6 MB gzipped, about 2 to 3 GB per 60 days.

## Tests
`npm test` (offline). `SIMULATE=1 SIM_SECONDS=10 node src/index.mjs` runs on fake data with no network. Not tested: the real Binance websocket (blocked from the build sandbox).

---
## ملاحظة الإعداد (عربي)
- بيجمع بيانات عامة من بينانس فقط (دفتر الأوامر، حجم البيع والشراء، التصفيات، Open Interest) لـ 8 عملات. بدون مفاتيح، بدون حساب، ما بيفتح أي أوامر.
- Node.js إصدار 22 أو أحدث. أمر التشغيل من داخل المجلد: `node src/index.mjs`
- افتح Console: لازم تشوف `start` ثم `ws_connected`. إذا طلعت `binance_blocked` يعني موقع السيرفر ممنوع، اطلب سيرفر بدولة ثانية.
- لا تحذف أي ملف من data. نزّل نسخة منها كل أسبوع.
- شغّل `npm run check` من وقت لوقت. المطلوب 60 يوم صالح على 6 عملات قبل أي نظر للنتائج.
- ما في ضمان إنو في ميزة؛ هاد جمع بيانات فقط.
