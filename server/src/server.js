const { createApp } = require('./app');

async function startServer() {
  const { app, config, logger, storage, scheduleService } = createApp();
  await storage.init();
  await scheduleService.runSchedulerTick();
  scheduleService.startScheduler();

  const server = app.listen(config.port, () => {
    logger.info('CHITTI AI Backend listening', {
      port: config.port,
      env: config.nodeEnv,
      pollingIntervalMs: config.pollingIntervalMs,
      offlineThresholdMs: config.deviceOfflineThresholdMs,
      timezone: config.defaultTimezone,
      storageType: storage.getType()
    });
  });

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
}

startServer().catch((err) => {
  console.error(JSON.stringify({
    ts: new Date().toISOString(),
    level: 'error',
    msg: 'Failed to start server',
    error: err && err.message ? err.message : String(err)
  }));
  process.exit(1);
});
