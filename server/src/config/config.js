const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function parseIntInRange(value, fallback, name, min = 1, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid configuration for ${name}: expected an integer between ${min} and ${max}`);
  }
  return parsed;
}

function parseCorsOrigins(raw) {
  if (!raw || raw.trim() === '*') return '*';
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function resolvePersistentSessionSecret(storageFile) {
  const secretFile = path.join(path.dirname(storageFile), '.session-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Not created yet
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Fallback to in-memory generated secret if directory is read-only
  }
  return generated;
}

function loadConfig(overrides = {}) {
  const serverRoot = path.resolve(__dirname, '../..');
  const rawStorageFile = overrides.storageFile || process.env.STORAGE_FILE || './data/store.json';
  const storageFile = path.isAbsolute(rawStorageFile)
    ? rawStorageFile
    : path.resolve(serverRoot, rawStorageFile);

  const deviceToken = overrides.deviceToken !== undefined
    ? overrides.deviceToken
    : process.env.DEVICE_TOKEN;

  if (!deviceToken || typeof deviceToken !== 'string' || deviceToken.trim().length < 8) {
    throw new Error('DEVICE_TOKEN environment variable is required and must be at least 8 characters');
  }

  const rawDashboardPasscode = overrides.dashboardPasscode !== undefined
    ? overrides.dashboardPasscode
    : process.env.DASHBOARD_PASSCODE;
  const dashboardPasscode = typeof rawDashboardPasscode === 'string' && rawDashboardPasscode.trim().length > 0
    ? rawDashboardPasscode.trim()
    : null;

  const rawSessionSecret = overrides.dashboardSessionSecret !== undefined
    ? overrides.dashboardSessionSecret
    : process.env.DASHBOARD_SESSION_SECRET;
  const dashboardSessionSecret = typeof rawSessionSecret === 'string' && rawSessionSecret.trim().length >= 16
    ? rawSessionSecret.trim()
    : resolvePersistentSessionSecret(storageFile);

  const rawTimezone = overrides.defaultTimezone || process.env.DEFAULT_TIMEZONE || 'Asia/Kolkata';
  const rawStorageBackend = (
    overrides.storageBackend !== undefined
      ? overrides.storageBackend
      : (overrides.storageFile !== undefined ? 'json' : (process.env.STORAGE_BACKEND || 'json'))
  ).trim().toLowerCase();
  const supabaseUrl = (overrides.supabaseUrl !== undefined ? overrides.supabaseUrl : (process.env.SUPABASE_URL || '')).trim();
  const supabaseServiceRoleKey = (
    overrides.supabaseServiceRoleKey !== undefined
      ? overrides.supabaseServiceRoleKey
      : (process.env.SUPABASE_SERVICE_ROLE_KEY || '')
  ).trim();
  const geminiApiKey = (
    overrides.geminiApiKey !== undefined
      ? overrides.geminiApiKey
      : (process.env.GEMINI_API_KEY || '')
  ).trim();

  if (rawStorageBackend === 'supabase' && (!supabaseUrl || !supabaseServiceRoleKey)) {
    throw new Error('STORAGE_BACKEND=supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  }

  return {
    nodeEnv: overrides.nodeEnv || process.env.NODE_ENV || 'development',
    port: parseIntInRange(overrides.port ?? process.env.PORT, 5000, 'PORT', 0, 65535),
    logLevel: overrides.logLevel || process.env.LOG_LEVEL || 'info',
    corsOrigin: overrides.corsOrigin !== undefined
      ? overrides.corsOrigin
      : parseCorsOrigins(process.env.CORS_ORIGIN),
    deviceToken: deviceToken.trim(),
    dashboardAuthEnabled: Boolean(dashboardPasscode),
    dashboardPasscode,
    dashboardSessionSecret,
    dashboardSessionTtlMs: parseIntInRange(
      overrides.dashboardSessionTtlMs ?? process.env.DASHBOARD_SESSION_TTL_MS,
      86400000,
      'DASHBOARD_SESSION_TTL_MS'
    ),
    defaultTimezone: rawTimezone.trim(),
    reminderCheckIntervalMs: parseIntInRange(
      overrides.reminderCheckIntervalMs ?? process.env.REMINDER_CHECK_INTERVAL_MS,
      15000,
      'REMINDER_CHECK_INTERVAL_MS'
    ),
    storageBackend: rawStorageBackend === 'supabase' ? 'supabase' : 'json',
    supabaseUrl,
    supabaseServiceRoleKey,
    defaultDeviceId: (overrides.defaultDeviceId || process.env.DEFAULT_DEVICE_ID || 'CHITTI_001').trim(),
    pollingIntervalMs: parseIntInRange(
      overrides.pollingIntervalMs ?? process.env.POLLING_INTERVAL_MS,
      350,
      'POLLING_INTERVAL_MS',
      150,
      60000
    ),
    deviceOfflineThresholdMs: parseIntInRange(
      overrides.deviceOfflineThresholdMs ?? process.env.DEVICE_OFFLINE_THRESHOLD_MS,
      10000,
      'DEVICE_OFFLINE_THRESHOLD_MS'
    ),
    supabaseCacheTtlDeviceMs: parseIntInRange(
      overrides.supabaseCacheTtlDeviceMs ?? process.env.SUPABASE_CACHE_TTL_DEVICE_MS,
      2500,
      'SUPABASE_CACHE_TTL_DEVICE_MS',
      0,
      300000
    ),
    supabaseCacheTtlCommandMs: parseIntInRange(
      overrides.supabaseCacheTtlCommandMs ?? process.env.SUPABASE_CACHE_TTL_COMMAND_MS,
      2500,
      'SUPABASE_CACHE_TTL_COMMAND_MS',
      0,
      300000
    ),
    supabaseCacheTtlScheduleMs: parseIntInRange(
      overrides.supabaseCacheTtlScheduleMs ?? process.env.SUPABASE_CACHE_TTL_SCHEDULE_MS,
      5000,
      'SUPABASE_CACHE_TTL_SCHEDULE_MS',
      0,
      300000
    ),
    supabaseCacheTtlSettingsMs: parseIntInRange(
      overrides.supabaseCacheTtlSettingsMs ?? process.env.SUPABASE_CACHE_TTL_SETTINGS_MS,
      5000,
      'SUPABASE_CACHE_TTL_SETTINGS_MS',
      0,
      300000
    ),
    storageFile,
    maxCommandHistory: parseIntInRange(
      overrides.maxCommandHistory ?? process.env.MAX_COMMAND_HISTORY,
      100,
      'MAX_COMMAND_HISTORY'
    ),
    geminiApiKey,
    geminiModel: (overrides.geminiModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    geminiTimeoutMs: parseIntInRange(
      overrides.geminiTimeoutMs ?? process.env.GEMINI_TIMEOUT_MS,
      15000,
      'GEMINI_TIMEOUT_MS',
      100,
      60000
    ),
    geminiMaxHistoryTurns: parseIntInRange(
      overrides.geminiMaxHistoryTurns ?? process.env.GEMINI_MAX_HISTORY_TURNS,
      12,
      'GEMINI_MAX_HISTORY_TURNS',
      1,
      40
    ),
    geminiRateLimitMax: parseIntInRange(
      overrides.geminiRateLimitMax ?? process.env.GEMINI_RATE_LIMIT_MAX,
      20,
      'GEMINI_RATE_LIMIT_MAX',
      1,
      200
    ),
    geminiRateLimitWindowMs: parseIntInRange(
      overrides.geminiRateLimitWindowMs ?? process.env.GEMINI_RATE_LIMIT_WINDOW_MS,
      60000,
      'GEMINI_RATE_LIMIT_WINDOW_MS',
      1000,
      3600000
    )
  };
}

module.exports = { loadConfig };
