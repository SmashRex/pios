#!/usr/bin/env node
// Bounded-concurrency HTTP load tester. Use only against systems you own or are authorized to test.
const { performance } = require('node:perf_hooks');
const { parseArgs } = require('node:util');
function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index), high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}
function options() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    concurrency: { type: 'string', default: '10' }, duration: { type: 'string', default: '10' },
    method: { type: 'string', default: 'GET' }, timeout: { type: 'string', default: '10000' },
    header: { type: 'string', multiple: true }, body: { type: 'string' }, help: { type: 'boolean' }
  }});
  if (values.help || !positionals[0]) {
    console.log('Usage: node api-load-tester.js URL [--concurrency 10] [--duration 10] [--method GET] [--timeout 10000] [--header "Key: value"] [--body JSON]'); process.exit(0);
  }
  const concurrency = Number(values.concurrency), duration = Number(values.duration), timeout = Number(values.timeout);
  if (![concurrency, duration, timeout].every(Number.isFinite) || concurrency < 1 || concurrency > 500 || duration <= 0 || duration > 3600 || timeout <= 0) throw new Error('Invalid limits: concurrency 1-500, duration 0-3600s, timeout > 0.');
  const headers = Object.fromEntries((values.header || []).map(h => { const i = h.indexOf(':'); if (i < 1) throw new Error(`Invalid header: ${h}`); return [h.slice(0, i).trim(), h.slice(i + 1).trim()]; }));
  return { url: new URL(positionals[0]).toString(), concurrency, duration, timeout, method: values.method.toUpperCase(), headers, body: values.body };
}
async function main() {
  const cfg = options(), results = [], deadline = performance.now() + cfg.duration * 1000;
  if (cfg.body && !cfg.headers['content-type']) cfg.headers['content-type'] = 'application/json';
  console.log(`Testing ${cfg.method} ${cfg.url} with concurrency=${cfg.concurrency} for ${cfg.duration}s`);
  async function worker() {
    while (performance.now() < deadline) {
      const start = performance.now();
      try {
        const response = await fetch(cfg.url, { method: cfg.method, headers: cfg.headers, body: ['GET','HEAD'].includes(cfg.method) ? undefined : cfg.body, signal: AbortSignal.timeout(cfg.timeout) });
        const bytes = (await response.arrayBuffer()).byteLength;
        results.push({ ok: response.ok, status: response.status, ms: performance.now() - start, bytes });
      } catch (error) { results.push({ ok: false, status: 0, ms: performance.now() - start, bytes: 0, error: error.name }); }
    }
  }
  await Promise.all(Array.from({ length: cfg.concurrency }, worker));
  const elapsed = cfg.duration, times = results.filter(r => r.ok).map(r => r.ms);
  const failures = results.filter(r => !r.ok), bytes = results.reduce((sum, r) => sum + r.bytes, 0);
  const report = { url: cfg.url, method: cfg.method, durationSeconds: elapsed, concurrency: cfg.concurrency, total: results.length, success: times.length, failed: failures.length, requestsPerSecond: +(results.length / elapsed).toFixed(2), latencyMs: { p50: +percentile(times,.5).toFixed(2), p95: +percentile(times,.95).toFixed(2), p99: +percentile(times,.99).toFixed(2), min: +(times.length ? Math.min(...times) : 0).toFixed(2), max: +Math.max(...times,0).toFixed(2) }, bytesReceived: bytes, errors: failures.reduce((a,r) => { const k = r.error || `HTTP_${r.status}`; a[k]=(a[k]||0)+1; return a; }, {}) };
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
