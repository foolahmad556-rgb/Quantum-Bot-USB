#!/usr/bin/env node
/**
 * Read-only Binance Futures diagnostics.
 * Checks server time and signed account/position permissions.
 * Never places, cancels, or modifies an order.
 *
 * Usage:
 *   EXECUTION_MODE=TESTNET \
 *   BINANCE_API_KEY=... BINANCE_API_SECRET=... \
 *   node tools/binance-diagnostics.mjs
 *
 * Optional:
 *   BINANCE_BASE_URL=https://fapi.binance.com
 *   BINANCE_RECV_WINDOW=5000
 */
import crypto from 'node:crypto';

const mode = (process.env.EXECUTION_MODE || 'TESTNET').trim().toUpperCase();
const baseUrl = (process.env.BINANCE_BASE_URL || (
  mode === 'LIVE' || mode === 'PRODUCTION'
    ? 'https://fapi.binance.com'
    : 'https://testnet.binancefuture.com'
)).replace(/\/$/, '');
const apiKey = process.env.BINANCE_API_KEY || process.env.EXCHANGE_API_KEY || '';
const apiSecret = process.env.BINANCE_API_SECRET || process.env.EXCHANGE_API_SECRET || '';
const recvWindow = String(Number(process.env.BINANCE_RECV_WINDOW || 5000));
const timeoutMs = 15_000;

function redact(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/(X-MBX-APIKEY|api[-_]?key|secret|signature|authorization|token)(["'\s:=]+)[^,\s"'}]+/gi, '$1$2[REDACTED]')
    .replace(/(signature=)[^&\s]+/gi, '$1[REDACTED]');
}

function printBody(body) {
  const safe = redact(body || '');
  try {
    console.log(JSON.stringify(JSON.parse(safe), null, 2));
  } catch {
    console.log(safe.slice(0, 20_000));
  }
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: { ...(options.headers || {}) },
    });
    const body = await response.text();
    const usedWeight = response.headers.get('x-mbx-used-weight-1m');
    const orderCount = response.headers.get('x-mbx-order-count-10s');
    console.log(`\n${options.method || 'GET'} ${path} -> HTTP ${response.status}`);
    console.log(`x-mbx-used-weight-1m=${usedWeight ?? 'n/a'} x-mbx-order-count-10s=${orderCount ?? 'n/a'}`);
    printBody(body);
    return { response, body };
  } finally {
    clearTimeout(timer);
  }
}

function signedQuery() {
  const timestamp = Date.now();
  const query = new URLSearchParams({ recvWindow, timestamp: String(timestamp) });
  const signature = crypto.createHmac('sha256', apiSecret)
    .update(query.toString())
    .digest('hex');
  query.set('signature', signature);
  return query.toString();
}

console.log(`Binance Futures diagnostics (read-only)`);
console.log(`mode=${mode} baseUrl=${baseUrl} recvWindow=${recvWindow}`);

if (!apiKey || !apiSecret) {
  console.error('Missing API credentials. Set BINANCE_API_KEY/BINANCE_API_SECRET or EXCHANGE_API_KEY/EXCHANGE_API_SECRET.');
  process.exitCode = 2;
} else {
  try {
    const localBefore = Date.now();
    const time = await request('/fapi/v1/time');
    let serverTime;
    try { serverTime = JSON.parse(time.body).serverTime; } catch {}
    if (Number.isFinite(serverTime)) {
      const offset = Number(serverTime) - localBefore;
      console.log(`serverOffsetMs≈${offset} (positive means Binance is ahead)`);
      if (Math.abs(offset) > 1000) console.warn('WARNING: clock offset exceeds 1 second; signed requests may fail with -1021.');
    }

    const headers = { 'X-MBX-APIKEY': apiKey };
    await request(`/fapi/v2/account?${signedQuery()}`, { headers });
    await request(`/fapi/v2/positionRisk?${signedQuery()}`, { headers });
    console.log('\nNo trading endpoint was called.');
  } catch (error) {
    console.error(`Diagnostic request failed: ${error.name === 'AbortError' ? 'timeout' : redact(error.message)}`);
    process.exitCode = 1;
  }
}
