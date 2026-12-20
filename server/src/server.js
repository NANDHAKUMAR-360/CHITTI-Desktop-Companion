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

let processHandlersRegistered = false;
let activeServer = null;
let activeScheduleService = null;
let activeLogger = null;

async function startServer() {
  const { app, config, logger, storage, scheduleService } = createApp();
  await storage.init();
  activeScheduleService = scheduleService;
  activeLogger = logger;

  if (!processHandlersRegistered) {
    processHandlersRegistered = true;
    process.on('unhandledRejection', (reason) => {
      (activeLogger || console).error('Unhandled promise rejection (process kept alive)', {
        error: reason && reason.message ? reason.message : String(reason)
      });
    });
    process.on('uncaughtException', (err) => {
      (activeLogger || logger).error('Fatal uncaught exception on server; shutting down for restart', {
        error: err && err.message ? err.message : String(err),
        code: err && err.code ? err.code : undefined
      });
      if (activeScheduleService) {
        try {
          activeScheduleService.stopScheduler();
        } catch {}
      }
      if (activeServer) {
        const forceExitTimer = setTimeout(() => process.exit(1), 1500);
        if (forceExitTimer.unref) forceExitTimer.unref();
        try {
          activeServer.close(() => process.exit(1));
        } catch {
          process.exit(1);
        }
      } else {
        process.exit(1);
      }
    });
  }

  try {
    await scheduleService.runSchedulerTick();
  } catch (err) {
    logger.warn('Initial reminder scheduler tick deferred after transient failure', {
      error: err && err.message ? err.message : String(err)
    });
  }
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
  activeServer = server;

  function shutdown(signal) {
    logger.info('Shutdown signal received', { signal });
    scheduleService.stopScheduler();
    server.close(() => {
      if (activeServer === server) activeServer = null;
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
