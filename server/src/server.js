const { createApp } = require('./app');

function applyHttpServerTimeouts(server, {
  keepAliveTimeoutMs = 65000,
  headersTimeoutMs = 66000,
  requestTimeoutMs = 30000
} = {}) {
  if (!server) return server;
  server.keepAliveTimeout = keepAliveTimeoutMs;
  server.headersTimeout = headersTimeoutMs;
  server.requestTimeout = requestTimeoutMs;
  return server;
}

async function startServer() {
  const { app, config, logger, storage, scheduleService } = createApp();
  await storage.init();
  await scheduleService.runSchedulerTick();
  scheduleService.startScheduler();

  const server = applyHttpServerTimeouts(
    app.listen(config.port, () => {
      logger.info('CHITTI AI Backend listening', {
        port: config.port,
        env: config.nodeEnv,
        pollingIntervalMs: config.pollingIntervalMs,
        offlineThresholdMs: config.deviceOfflineThresholdMs,
        timezone: config.defaultTimezone,
        storageType: storage.getType()
      });
    })
  );

  function shutdown(signal) {
    logger.info('Shutdown signal received', { signal });
    scheduleService.stopScheduler();
    server.close(() => {
      logger.info('HTTP server closed');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error(JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      msg: 'Failed to start server',
      error: err && err.message ? err.message : String(err)
    }));
    process.exit(1);
  });
}

module.exports = {
  startServer,
  applyHttpServerTimeouts
};
