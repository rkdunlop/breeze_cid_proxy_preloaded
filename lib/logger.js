'use strict';
function createLogger({ now = Date.now, out = console.log, error = console.error } = {}) {
  return (level, event, fields = {}) => {
    const line = JSON.stringify({ ts: new Date(now()).toISOString(), level, event, ...fields });
    (level === 'error' ? error : out)(line);
  };
}
function createMetrics() {
  const counts = { hit: 0, miss: 0, invalid: 0, unavailable: 0, aborted: 0 };
  let lastRequestAt = null, durationSum = 0, durationMax = 0;
  const bounds = [1, 5, 10, 25, 50, 100, 250, 1000, 2000];
  const bins = Array(bounds.length + 1).fill(0);
  return {
    record(outcome, ms, now) {
      counts[outcome]++;
      lastRequestAt = new Date(now).toISOString();
      durationSum += ms; durationMax = Math.max(durationMax, ms);
      const idx = bounds.findIndex((n) => ms <= n);
      bins[idx === -1 ? bounds.length : idx]++;
    },
    snapshot() {
      const total = Object.values(counts).reduce((a,b) => a+b,0);
      return { scope: 'process', ...counts, total,
        hitRate: counts.hit + counts.miss ? counts.hit / (counts.hit + counts.miss) : null,
        lastRequestAt, meanDurationMs: total ? durationSum/total : null, maxDurationMs: total ? durationMax : null,
        latencyBucketsMs: [...bounds.map((maxMs,i)=>({ maxMs, count: bins[i] })),{ maxMs: null, count: bins.at(-1) }] };
    },
  };
}
module.exports = { createLogger, createMetrics };
