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
const { createGeminiService } = require('./services/geminiService');
const { createEmotionEngine } = require('./services/emotionEngine');
const { createActionPlanner } = require('./services/actionPlanner');
const { createProactiveService } = require('./services/proactiveService');
const { createDeviceController } = require('./controllers/deviceController');
const { createCommandController } = require('./controllers/commandController');
const { createAuthController } = require('./controllers/authController');
const { createDashboardController } = require('./controllers/dashboardController');
const { createCalendarController } = require('./controllers/calendarController');
const { createAiController } = require('./controllers/aiController');
const { createDeviceAuthMiddleware } = require('./middleware/authMiddleware');
const { createDashboardAuthMiddleware } = require('./middleware/dashboardAuthMiddleware');
const { notFoundHandler, createErrorHandler } = require('./middleware/errorMiddleware');
const { createDeviceRouter } = require('./routes/deviceRoutes');
const { createCommandRouter } = require('./routes/commandRoutes');
const { createAuthRouter } = require('./routes/authRoutes');
const { createDashboardRouter } = require('./routes/dashboardRoutes');
const { createCalendarRouter } = require('./routes/calendarRoutes');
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
  const scheduleService = createScheduleService({
    storage,
    commandService,
    deviceService,
    config,
    logger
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
    config
  });
  const calendarController = createCalendarController({
    scheduleService,
    deviceService,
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
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-device-token']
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
    res.json({
      ok: true,
      status: 'healthy',
      service: 'chitti-ai-backend',
      stage: 2,
      uptimeSec: Math.floor(process.uptime()),
      pollingIntervalMs: config.pollingIntervalMs,
      offlineThresholdMs: config.deviceOfflineThresholdMs,
      storageType: storage.getType(),
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', createAuthRouter({ authController }));
  app.use('/api/dashboard', createDashboardRouter({ dashboardController, requireDashboardAuth }));
  app.use('/api/calendar', createCalendarRouter({ calendarController, requireDashboardAuth }));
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
    geminiService,
    proactiveService
  };
}

module.exports = { createApp };
