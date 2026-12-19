const { AsyncLocalStorage } = require('async_hooks');

const requestTimingStorage = new AsyncLocalStorage();

function createRequestTimingContext() {
  return {
    startNs: process.hrtime.bigint(),
    metrics: {
      db_read: 0,
      db_write: 0
    },
    dbOps: 0
  };
}

function runWithRequestTiming(fn) {
  const ctx = createRequestTimingContext();
  return requestTimingStorage.run(ctx, fn);
}

function recordTiming(metric, durationMs) {
  const ctx = requestTimingStorage.getStore();
  if (!ctx || !Number.isFinite(durationMs) || durationMs < 0) return;
  ctx.metrics[metric] = (ctx.metrics[metric] || 0) + durationMs;
  if (metric === 'db_read' || metric === 'db_write') {
    ctx.dbOps += 1;
  }
}

async function measureAsync(metric, fn) {
  const startNs = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
    recordTiming(metric, durationMs);
  }
}

function getRequestTimingSummary() {
  const ctx = requestTimingStorage.getStore();
  if (!ctx) return null;
  const totalMs = Number(process.hrtime.bigint() - ctx.startNs) / 1e6;
  return {
    totalMs: Number(totalMs.toFixed(2)),
    dbReadMs: Number((ctx.metrics.db_read || 0).toFixed(2)),
    dbWriteMs: Number((ctx.metrics.db_write || 0).toFixed(2)),
    dbOps: ctx.dbOps
  };
}

function formatServerTimingHeader(summary) {
  if (!summary) return '';
  return [
    `total;dur=${summary.totalMs}`,
    `db_read;dur=${summary.dbReadMs}`,
    `db_write;dur=${summary.dbWriteMs}`
  ].join(', ');
}

module.exports = {
  runWithRequestTiming,
  recordTiming,
  measureAsync,
  getRequestTimingSummary,
  formatServerTimingHeader
};
