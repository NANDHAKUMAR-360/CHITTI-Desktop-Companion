const express = require('express');
const cors = require('cors');
const { loadConfig } = require('./config/config');
const { createLogger } = require('./utils/logger');
const { runWithRequestTiming, getRequestTimingSummary, formatServerTimingHeader } = require('./utils/timing');
const { JsonStorageService } = require('./services/storageService');
const { SupabaseStorageService } = require('./services/supabaseStorageService');
const { createDeviceService } = require('./services/deviceService');
const { createCommandService } = require('./services/commandService');
const { createScheduleService } = require('./services/scheduleService');
const { createReminderQueueService } = require('./services/reminderQueueService');
const { createHydrationService } = require('./services/hydrationService');
const { createPendingReminderStore } = require('./services/pendingReminderStore');
const { createAiReminderHandler } = require('./services/aiReminderHandler');
const { createGeminiService } = require('./services/geminiService');
const { createEmotionEngine } = require('./services/emotionEngine');
const { createActionPlanner } = require('./services/actionPlanner');
const { createProactiveService } = require('./services/proactiveService');
const { createDeviceController } = require('./controllers/deviceController');
const { createCommandController } = require('./controllers/commandController');
const { createAuthController } = require('./controllers/authController');
const { createDashboardController } = require('./controllers/dashboardController');
const { createCalendarController } = require('./controllers/calendarController');
const { createReminderController } = require('./controllers/reminderController');
const { createHydrationController } = require('./controllers/hydrationController');
const { createAiController } = require('./controllers/aiController');
const { createDeviceAuthMiddleware } = require('./middleware/authMiddleware');
const { createDashboardAuthMiddleware } = require('./middleware/dashboardAuthMiddleware');
const { notFoundHandler, createErrorHandler } = require('./middleware/errorMiddleware');
const { createDeviceRouter } = require('./routes/deviceRoutes');
const { createCommandRouter } = require('./routes/commandRoutes');
const { createAuthRouter } = require('./routes/authRoutes');
const { createDashboardRouter } = require('./routes/dashboardRoutes');
const { createCalendarRouter } = require('./routes/calendarRoutes');
const { createReminderRouter } = require('./routes/reminderRoutes');
const { createHydrationRouter } = require('./routes/hydrationRoutes');
const { createAiRouter } = require('./routes/aiRoutes');

function createApp(configOverrides = {}) {
  const config = loadConfig(configOverrides);
  const logger = createLogger(config.logLevel);
  const storage = configOverrides.storage || (config.storageBackend === 'supabase'
    ? new SupabaseStorageService({
        url: config.supabaseUrl,
        serviceRoleKey: config.supabaseServiceRoleKey,
        logger,
        cacheTtls: {
          deviceMs: config.supabaseCacheTtlDeviceMs,
          commandMs: config.supabaseCacheTtlCommandMs,
          scheduleMs: config.supabaseCacheTtlScheduleMs,
          settingsMs: config.supabaseCacheTtlSettingsMs
        }
      })
    : new JsonStorageService(config.storageFile, logger));

  const deviceService = createDeviceService({ storage, config, logger });
  const commandService = createCommandService({ storage, config, logger });
  const reminderQueueService = createReminderQueueService({
    storage,
    commandService,
    config,
    logger,
    nowFn: configOverrides.reminderNowFn || (() => Date.now())
  });
  const scheduleService = createScheduleService({
    storage,
    commandService,
    deviceService,
    reminderQueueService,
    config,
    logger,
    nowFn: configOverrides.reminderNowFn || (() => Date.now())
  });
  const hydrationService = createHydrationService({
    storage,
    config,
    logger,
    nowFn: configOverrides.hydrationNowFn || (() => Date.now())
  });
  const aiNowFn = configOverrides.aiNowFn || configOverrides.reminderNowFn || (() => Date.now());
  const pendingReminderStore = createPendingReminderStore({
    ttlMs: configOverrides.pendingIntentTtlMs,
    nowFn: aiNowFn
  });
  const aiReminderHandler = createAiReminderHandler({
    scheduleService,
    reminderQueueService,
    hydrationService,
    pendingStore: pendingReminderStore,
    config,
    logger,
    nowFn: aiNowFn
  });
  const geminiService = createGeminiService({
    config,
    logger,
    aiClientFactory: configOverrides.aiClientFactory || null
  });
  const emotionEngine = createEmotionEngine();
  const actionPlanner = createActionPlanner();
  const proactiveService = createProactiveService({
    storage,
    deviceService,
    scheduleService,
    config,
    logger
  });

  const deviceController = createDeviceController({
    deviceService,
    commandService,
    scheduleService,
    reminderQueueService,
    hydrationService,
    config
  });
  const commandController = createCommandController({
    commandService,
    config
  });
  const authController = createAuthController({ config, logger });
  const dashboardController = createDashboardController({
    deviceService,
    commandService,
    scheduleService,
    hydrationService,
    reminderQueueService,
    storage,
    config
  });
  const calendarController = createCalendarController({
    scheduleService,
    deviceService,
    config
  });
  const reminderController = createReminderController({
    reminderQueueService,
    config
  });
  const hydrationController = createHydrationController({
    hydrationService,
    config
  });
  const aiController = createAiController({
    geminiService,
    emotionEngine,
    actionPlanner,
    proactiveService,
    commandService,
    deviceService,
    scheduleService,
    aiReminderHandler,
    config
  });

  const requireDeviceAuth = createDeviceAuthMiddleware(config, logger);
  const requireDashboardAuth = createDashboardAuthMiddleware(config, logger);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-device-token', 'Idempotency-Key']
  }));

  const defaultJsonParser = express.json({ limit: '64kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/ai/transcribe') {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  app.use((req, res, next) => {
    runWithRequestTiming(() => {
      const origJson = res.json.bind(res);
      res.json = (body) => {
        const summary = getRequestTimingSummary();
        if (summary && !res.headersSent) {
          res.setHeader('Server-Timing', formatServerTimingHeader(summary));
        }
        return origJson(body);
      };

      res.on('finish', () => {
        const summary = getRequestTimingSummary();
        logger.info('HTTP request', {
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
          durationMs: summary ? summary.totalMs : 0,
          dbReadMs: summary ? summary.dbReadMs : 0,
          dbWriteMs: summary ? summary.dbWriteMs : 0,
          dbOps: summary ? summary.dbOps : 0
        });
      });
      next();
    });
  });

  app.get('/api/health', (_req, res) => {
    const schemaWarnings = typeof storage.getSchemaWarnings === 'function'
      ? storage.getSchemaWarnings()
      : [];
    res.json({
      ok: true,
      status: 'healthy',
      service: 'chitti-ai-backend',
      stage: 2,
      uptimeSec: Math.floor(process.uptime()),
      pollingIntervalMs: config.pollingIntervalMs,
      offlineThresholdMs: config.deviceOfflineThresholdMs,
      storageType: storage.getType(),
      ...(schemaWarnings.length > 0 ? { schemaWarnings } : {}),
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', createAuthRouter({ authController }));
  app.use('/api/dashboard', createDashboardRouter({ dashboardController, requireDashboardAuth }));
  app.use('/api/calendar', createCalendarRouter({ calendarController, requireDashboardAuth }));
  app.use('/api/reminders', createReminderRouter({ reminderController, requireDashboardAuth }));
  app.use('/api/hydration', createHydrationRouter({ hydrationController, requireDashboardAuth }));
  app.use('/api/device', createDeviceRouter({ deviceController, requireDeviceAuth }));
  app.use('/api/commands', createCommandRouter({ commandController, requireDashboardAuth }));
  app.use('/api/ai', createAiRouter({ aiController, requireDashboardAuth, config }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return {
    app,
    config,
    logger,
    storage,
    deviceService,
    commandService,
    scheduleService,
    reminderQueueService,
    hydrationService,
    geminiService,
    proactiveService
  };
}

module.exports = { createApp };
