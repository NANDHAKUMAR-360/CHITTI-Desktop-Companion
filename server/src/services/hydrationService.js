const { AppError, isPlainObject } = require('../utils/validators');
const { getZonedParts } = require('./scheduleService');
const {
  DEFAULT_HYDRATION_CONFIG,
  validateIsoDateOnly
} = require('./reminderStorageHelpers');

const CONFIG_FIELDS = new Set([
  'waterGoal',
  'waterIntervalMinutes',
  'waterStartHour',
  'waterEndHour',
  'waterReminderEnabled',
  'persistentUntilTouch'
]);

const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 200;

function formatHydrationPayload(stored, deviceId, todayDateStr, tz) {
  const base = stored || {
    deviceId,
    ...DEFAULT_HYDRATION_CONFIG,
    waterCount: 0,
    waterDate: todayDateStr,
    lastReminderSlot: null,
    lastLoggedAt: null,
    updatedAt: null
  };

  const isSameDay = base.waterDate === todayDateStr;
  const effectiveCount = isSameDay ? (base.waterCount ?? 0) : 0;
  const goal = base.waterGoal ?? DEFAULT_HYDRATION_CONFIG.waterGoal;
  const remainingGlasses = Math.max(0, goal - effectiveCount);
  const progressPct = goal > 0 ? Math.min(100, Math.round((effectiveCount / goal) * 100)) : 0;

  return {
    config: {
      deviceId,
      waterGoal: goal,
      waterIntervalMinutes: base.waterIntervalMinutes ?? DEFAULT_HYDRATION_CONFIG.waterIntervalMinutes,
      waterStartHour: base.waterStartHour ?? DEFAULT_HYDRATION_CONFIG.waterStartHour,
      waterEndHour: base.waterEndHour ?? DEFAULT_HYDRATION_CONFIG.waterEndHour,
      waterReminderEnabled:
        base.waterReminderEnabled !== undefined ? Boolean(base.waterReminderEnabled) : true,
      persistentUntilTouch:
        base.persistentUntilTouch !== undefined ? Boolean(base.persistentUntilTouch) : true
    },
    intake: {
      waterCount: effectiveCount,
      waterDate: todayDateStr,
      waterGoal: goal,
      remainingGlasses,
      progressPct,
      goalReached: effectiveCount >= goal,
      lastLoggedAt: isSameDay ? (base.lastLoggedAt || null) : null
    },
    lastReminderSlot: base.lastReminderSlot || null,
    updatedAt: base.updatedAt || null,
    timezone: tz
  };
}

function createHydrationService({ storage, config, logger, nowFn = () => Date.now() }) {
  const idempotencyResults = new Map();
  const idempotencyInflight = new Map();

  function getTodayDateStr() {
    const tz = config.defaultTimezone || 'Asia/Kolkata';
    return {
      tz,
      dateStr: getZonedParts(new Date(nowFn()), tz).dateStr
    };
  }

  function pruneIdempotencyCache(nowMs) {
    for (const [k, entry] of idempotencyResults.entries()) {
      if (nowMs - entry.createdAt > IDEMPOTENCY_TTL_MS) {
        idempotencyResults.delete(k);
      }
    }
    while (idempotencyResults.size > MAX_IDEMPOTENCY_ENTRIES) {
      const oldest = idempotencyResults.keys().next().value;
      idempotencyResults.delete(oldest);
    }
  }

  async function getHydration(deviceId, { refresh = false } = {}) {
    const { tz, dateStr } = getTodayDateStr();
    const stored = await storage.getHydrationState(deviceId, { refresh });
    return formatHydrationPayload(stored, deviceId, dateStr, tz);
  }

  async function getDailyStatus(deviceId, { refresh = false } = {}) {
    const payload = await getHydration(deviceId, { refresh });
    return {
      deviceId,
      timezone: payload.timezone,
      ...payload.intake,
      waterReminderEnabled: payload.config.waterReminderEnabled,
      waterIntervalMinutes: payload.config.waterIntervalMinutes,
      waterStartHour: payload.config.waterStartHour,
      waterEndHour: payload.config.waterEndHour,
      persistentUntilTouch: payload.config.persistentUntilTouch,
      updatedAt: payload.updatedAt
    };
  }

  async function updateConfig(deviceId, rawPatch) {
    if (!isPlainObject(rawPatch)) {
      throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
    }

    const patch = {};
    for (const [key, val] of Object.entries(rawPatch)) {
      if (key === 'deviceId') continue;
      if (key === 'waterCount' || key === 'waterDate' || key === 'lastLoggedAt') {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          `Field "${key}" cannot be modified via hydration config endpoint`
        );
      }
      if (!CONFIG_FIELDS.has(key)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Unknown hydration config field: ${key}`);
      }
      if (val === undefined) continue;
      patch[key] = val;
    }

    if (Object.keys(patch).length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'At least one hydration configuration field is required');
    }

    const updated = await storage.saveHydrationConfig(deviceId, patch);
    const { tz, dateStr } = getTodayDateStr();
    logger.info('Hydration config updated', {
      deviceId,
      waterGoal: updated.waterGoal,
      waterIntervalMinutes: updated.waterIntervalMinutes
    });
    return formatHydrationPayload(updated, deviceId, dateStr, tz);
  }

  async function recordIntake(deviceId, rawInput = {}, { idempotencyKey = null } = {}) {
    if (rawInput !== undefined && !isPlainObject(rawInput)) {
      throw new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object');
    }

    const body = rawInput || {};
    const allowedIntakeFields = new Set([
      'deviceId',
      'incrementBy',
      'waterCount',
      'waterDate',
      'lastLoggedAt',
      'idempotencyKey'
    ]);
    for (const key of Object.keys(body)) {
      if (!allowedIntakeFields.has(key)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Unknown hydration intake field: ${key}`);
      }
    }
    if (body.waterCount !== undefined && body.incrementBy !== undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Specify either incrementBy or waterCount, not both');
    }
    const { tz, dateStr: todayDateStr } = getTodayDateStr();
    const targetDate = body.waterDate !== undefined
      ? validateIsoDateOnly(body.waterDate, 'waterDate', true)
      : todayDateStr;

    const intakePatch = { waterDate: targetDate };

    if (body.waterCount !== undefined) {
      if (typeof body.waterCount !== 'number' || !Number.isInteger(body.waterCount) || body.waterCount < 0 || body.waterCount > 100) {
        throw new AppError(400, 'VALIDATION_ERROR', 'waterCount must be an integer between 0 and 100');
      }
      intakePatch.waterCount = body.waterCount;
    } else if (body.incrementBy !== undefined) {
      if (typeof body.incrementBy !== 'number' || !Number.isInteger(body.incrementBy) || body.incrementBy < 1 || body.incrementBy > 20) {
        throw new AppError(400, 'VALIDATION_ERROR', 'incrementBy must be an integer between 1 and 20');
      }
      intakePatch.incrementBy = body.incrementBy;
    } else {
      intakePatch.incrementBy = 1;
    }

    if (body.lastLoggedAt !== undefined) {
      if (typeof body.lastLoggedAt !== 'string' || !Number.isFinite(Date.parse(body.lastLoggedAt))) {
        throw new AppError(400, 'VALIDATION_ERROR', 'lastLoggedAt must be a valid ISO-8601 timestamp');
      }
      intakePatch.lastLoggedAt = new Date(body.lastLoggedAt).toISOString();
    } else {
      intakePatch.lastLoggedAt = new Date(nowFn()).toISOString();
    }

    let cleanIdemKey = null;
    const rawIdem = idempotencyKey !== null && idempotencyKey !== undefined
      ? idempotencyKey
      : body.idempotencyKey;
    if (rawIdem !== undefined && rawIdem !== null && rawIdem !== '') {
      if (typeof rawIdem !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(rawIdem.trim())) {
        throw new AppError(400, 'VALIDATION_ERROR', 'idempotencyKey must be 1-128 valid identifier characters');
      }
      cleanIdemKey = `${deviceId}:${targetDate}:${rawIdem.trim()}`;
    }

    const nowMs = nowFn();
    pruneIdempotencyCache(nowMs);

    if (cleanIdemKey && idempotencyResults.has(cleanIdemKey)) {
      const cached = idempotencyResults.get(cleanIdemKey);
      return {
        ...structuredClone(cached.payload),
        deduplicated: true
      };
    }

    if (cleanIdemKey && idempotencyInflight.has(cleanIdemKey)) {
      const res = await idempotencyInflight.get(cleanIdemKey);
      return {
        ...structuredClone(res),
        deduplicated: true
      };
    }

    const executeWrite = async () => {
      const writePayload = cleanIdemKey ? { ...intakePatch, opId: cleanIdemKey } : intakePatch;
      const updated = await storage.updateDailyWaterIntake(deviceId, writePayload);
      const formatted = formatHydrationPayload(updated, deviceId, targetDate, tz);
      const wasDeduplicated = Boolean(updated?.deduplicatedOp);
      if (cleanIdemKey) {
        idempotencyResults.set(cleanIdemKey, {
          createdAt: nowFn(),
          payload: structuredClone(formatted)
        });
        pruneIdempotencyCache(nowFn());
      }
      logger.info(wasDeduplicated ? 'Hydration intake deduplicated from persisted ledger' : 'Hydration intake recorded', {
        deviceId,
        waterDate: targetDate,
        waterCount: formatted.intake.waterCount,
        waterGoal: formatted.intake.waterGoal
      });
      return {
        ...formatted,
        deduplicated: wasDeduplicated
      };
    };

    if (!cleanIdemKey) {
      return executeWrite();
    }

    const promise = executeWrite().finally(() => {
      idempotencyInflight.delete(cleanIdemKey);
    });
    idempotencyInflight.set(cleanIdemKey, promise);
    return promise;
  }

  async function recordDeviceIntakeBatch(deviceId, rawEvents) {
    if (!Array.isArray(rawEvents)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'waterIntakeEvents must be an array');
    }
    if (rawEvents.length > 16) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Cannot process more than 16 waterIntakeEvents in one batch');
    }

    const { dateStr: todayDateStr } = getTodayDateStr();
    const appliedOpIds = [];
    const deduplicatedOpIds = [];
    const staleDateOpIds = [];
    const rejectedOps = [];
    const acknowledgedOpIds = [];
    let latestPayload = null;

    for (const rawEv of rawEvents) {
      if (!isPlainObject(rawEv)) {
        rejectedOps.push({ opId: null, reason: 'Invalid event object' });
        continue;
      }

      const opId = typeof rawEv.opId === 'string' ? rawEv.opId.trim() : '';
      if (!opId || !/^[A-Za-z0-9_.:-]{1,64}$/.test(opId)) {
        rejectedOps.push({ opId: opId || null, reason: 'Valid opId is required' });
        continue;
      }

      const deltaRaw = rawEv.delta !== undefined ? rawEv.delta : rawEv.incrementBy;
      const delta = deltaRaw !== undefined ? Number(deltaRaw) : 1;
      if (!Number.isInteger(delta) || delta < 1 || delta > 10) {
        rejectedOps.push({ opId, reason: 'delta must be an integer between 1 and 10' });
        continue;
      }

      let evDate = todayDateStr;
      if (rawEv.waterDate !== undefined && rawEv.waterDate !== null && rawEv.waterDate !== '') {
        try {
          evDate = validateIsoDateOnly(rawEv.waterDate, 'waterDate', true);
        } catch (err) {
          rejectedOps.push({ opId, reason: err.message });
          continue;
        }
      }

      if (evDate < todayDateStr) {
        // Past-date offline tap must NOT roll back today's waterDate or overwrite today's count
        staleDateOpIds.push(opId);
        acknowledgedOpIds.push(opId);
        continue;
      }
      if (evDate > todayDateStr) {
        rejectedOps.push({ opId, reason: 'waterDate cannot be in the future' });
        continue;
      }

      const res = await recordIntake(
        deviceId,
        {
          incrementBy: delta,
          waterDate: todayDateStr,
          ...(rawEv.loggedAt ? { lastLoggedAt: rawEv.loggedAt } : {})
        },
        { idempotencyKey: `devop:${opId}` }
      );
      latestPayload = res;
      if (res.deduplicated) {
        deduplicatedOpIds.push(opId);
      } else {
        appliedOpIds.push(opId);
      }
      acknowledgedOpIds.push(opId);
    }

    if (!latestPayload) {
      latestPayload = await getHydration(deviceId, { refresh: false });
    }

    return {
      hydration: latestPayload,
      appliedOpIds,
      deduplicatedOpIds,
      staleDateOpIds,
      acknowledgedOpIds,
      rejectedOps
    };
  }

  return {
    getHydration,
    getDailyStatus,
    updateConfig,
    recordIntake,
    recordDeviceIntakeBatch
  };
}

module.exports = { createHydrationService };
