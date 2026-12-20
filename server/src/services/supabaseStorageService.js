const https = require('https');
const { createClient } = require('@supabase/supabase-js');
const { measureAsync } = require('../utils/timing');
const {
  applyCreatePersistentReminder,
  applyDailyWaterIntakeUpdate,
  applyExpireReminder,
  applyHydrationConfigUpdate,
  applyRecordReminderDismissal,
  applySnoozeReminder,
  applyUpdateReminderDisplayState,
  buildActiveReminderSummary,
  normalizeReminderPersistenceFields,
  sortQueuedReminders
} = require('./reminderStorageHelpers');

function rowsEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function createIpv4KeepAliveFetch() {
  const agent = new https.Agent({
    keepAlive: true,
    keepAliveMsecs: 25000,
    maxSockets: 10,
    family: 4
  });

  function sendOnce(u, method, headers, body, signal) {
    if (signal && signal.aborted) {
      return Promise.reject(new Error('Request aborted'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let hardTimer = null;
      let onAbort = null;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        if (hardTimer) {
          clearTimeout(hardTimer);
          hardTimer = null;
        }
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
          onAbort = null;
        }
        fn(val);
      };

      const req = https.request({
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method,
        headers,
        agent,
        timeout: 10000
      }, (res) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const noBodyStatus = res.statusCode === 204 || res.statusCode === 304 || method === 'HEAD';
          done(resolve, new Response(noBodyStatus ? null : buf, {
            status: res.statusCode,
            statusText: res.statusMessage,
            headers: res.headers
          }));
        });
        res.on('error', (err) => done(reject, err));
      });

      hardTimer = setTimeout(() => {
        req.destroy(new Error('Supabase HTTPS request timeout'));
      }, 12000);
      if (hardTimer.unref) hardTimer.unref();

      if (signal) {
        onAbort = () => req.destroy(new Error('Request aborted'));
        signal.addEventListener('abort', onAbort, { once: true });
      }

      req.on('timeout', () => req.destroy(new Error('Supabase HTTPS request timeout')));
      req.on('error', (err) => done(reject, err));

      if (body !== undefined && body !== null) {
        req.write(typeof body === 'string' || Buffer.isBuffer(body) ? body : Buffer.from(body));
      }
      req.end();
    });
  }

  return async function ipv4Fetch(input, init = {}) {
    const target = typeof input === 'string' ? input : input.url;
    const u = new URL(target);

    const headers = {};
    if (init.headers) {
      if (typeof init.headers.forEach === 'function') {
        init.headers.forEach((v, k) => { headers[k] = v; });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) headers[k] = v;
      } else {
        Object.assign(headers, init.headers);
      }
    }

    const method = (init.method || 'GET').toUpperCase();
    try {
      return await sendOnce(u, method, headers, init.body, init.signal);
    } catch (err) {
      const transientReset = err && (err.code === 'ECONNRESET' || err.code === 'EPIPE' || /socket hang up/i.test(err.message));
      if ((method === 'GET' || method === 'HEAD') && transientReset && !init.signal?.aborted) {
        return sendOnce(u, method, headers, init.body, init.signal);
      }
      throw err;
    }
  };
}

/**
 * Supabase PostgreSQL storage adapter implementing the same async interface
 * as JsonStorageService. Uses SUPABASE_SERVICE_ROLE_KEY exclusively on backend.
 * Uses per-table queues, differential row upserts, IPv4 keep-alive transport,
 * and write-through caching so 350ms ESP32 syncs remain fast over HTTPS.
 */
class SupabaseStorageService {
  constructor({ url, serviceRoleKey, logger, client = null, cacheTtls = {}, nowFn = () => Date.now() }) {
    this.url = url;
    this.logger = logger;
    this.nowFn = nowFn;
    this.ttls = {
      deviceMs: Number.isFinite(cacheTtls.deviceMs) ? cacheTtls.deviceMs : 1000,
      commandMs: Number.isFinite(cacheTtls.commandMs) ? cacheTtls.commandMs : 1000,
      scheduleMs: Number.isFinite(cacheTtls.scheduleMs) ? cacheTtls.scheduleMs : 5000,
      settingsMs: Number.isFinite(cacheTtls.settingsMs) ? cacheTtls.settingsMs : 5000,
      hydrationMs: Number.isFinite(cacheTtls.hydrationMs)
        ? cacheTtls.hydrationMs
        : (Number.isFinite(cacheTtls.settingsMs) ? cacheTtls.settingsMs : 5000)
    };
    this.client = client || createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      },
      global: {
        fetch: createIpv4KeepAliveFetch()
      }
    });
    this.queues = {
      devices: Promise.resolve(),
      commands: Promise.resolve(),
      events: Promise.resolve(),
      reminders: Promise.resolve(),
      reminderLogs: Promise.resolve(),
      settings: Promise.resolve(),
      hydration: Promise.resolve()
    };
    this.initialized = false;
    this.lastDeviceCloudSyncAt = new Map();
    this.dirtyDevices = new Set();
    this.deviceWriteEpoch = new Map();
    this.schemaWarnings = new Set();
    this.optionalMigratedColumns = new Set([
      'is_alarm',
      'animation_preset',
      'expires_at',
      'persistent_until_touch',
      'priority',
      'display_state',
      'displayed_at',
      'dismissed_at',
      'dismiss_source',
      'last_dismissed_slot',
      'snooze_until',
      'reminder_category',
      'dedupe_key',
      'processed_op_ids',
      'reminder_id',
      'slot_key'
    ]);
    this.cacheInvalidationEpoch = 0;
    this.inflightReads = new Map();
    this.cache = {
      devices: new Map(),
      commands: new Map(),
      events: new Map(),
      reminders: new Map(),
      reminderLogs: new Map(),
      settings: new Map(),
      hydration: new Map()
    };
    this.cacheFetchedAt = {
      devices: new Map(),
      commands: new Map(),
      events: new Map(),
      reminders: new Map(),
      reminderLogs: new Map(),
      settings: new Map(),
      hydration: new Map()
    };
  }

  getType() {
    return 'supabase';
  }

  getSchemaWarnings() {
    return [...this.schemaWarnings];
  }

  #isMissingTableError(errMsg, tableName) {
    if (!errMsg) return false;
    return (
      new RegExp(`Could not find the table ['"]?(?:public\\.)?${tableName}['"]?`, 'i').test(errMsg) ||
      new RegExp(`relation ['"]?(?:public\\.)?${tableName}['"]? does not exist`, 'i').test(errMsg) ||
      /\b42P01\b|\bPGRST205\b/i.test(errMsg)
    );
  }

  #extractMissingOptionalColumn(errMsg) {
    if (!errMsg) return null;
    const pgrstMatch = errMsg.match(/Could not find the '([a-z0-9_]+)' column/i);
    const pgMatch = errMsg.match(/column ["']?([a-z0-9_]+)["']? of relation/i);
    const col = (pgrstMatch && pgrstMatch[1]) || (pgMatch && pgMatch[1]) || null;
    if (col && this.optionalMigratedColumns.has(col)) return col;
    return null;
  }

  async #upsertWithOptionalColumnFallback(table, rows, upsertOpts, contextLabel) {
    let workingRows = rows;
    const stripped = new Set();
    for (let attempt = 0; attempt <= this.optionalMigratedColumns.size; attempt += 1) {
      const { error } = await measureAsync('db_write', () =>
        this.client.from(table).upsert(workingRows, upsertOpts)
      );
      if (!error) return;
      const missingCol = this.#extractMissingOptionalColumn(error.message);
      if (!missingCol || stripped.has(missingCol)) {
        throw new Error(`Supabase ${contextLabel} error: ${error.message}`);
      }
      stripped.add(missingCol);
      const warnTag = `${table}.${missingCol}`;
      if (!this.schemaWarnings.has(warnTag)) {
        this.schemaWarnings.add(warnTag);
        this.logger?.warn('Supabase column missing (run migrations 005-007); continuing with compatibility fallback', {
          table,
          column: missingCol
        });
      }
      workingRows = workingRows.map((row) => {
        const copy = { ...row };
        delete copy[missingCol];
        return copy;
      });
    }
  }

  invalidateCache() {
    this.cache.devices.clear();
    this.cache.commands.clear();
    this.cache.events.clear();
    this.cache.reminders.clear();
    this.cache.reminderLogs.clear();
    this.cache.settings.clear();
    this.cache.hydration.clear();
    this.cacheFetchedAt.devices.clear();
    this.cacheFetchedAt.commands.clear();
    this.cacheFetchedAt.events.clear();
    this.cacheFetchedAt.reminders.clear();
    this.cacheFetchedAt.reminderLogs.clear();
    this.cacheFetchedAt.settings.clear();
    this.cacheFetchedAt.hydration.clear();
    this.lastDeviceCloudSyncAt.clear();
    this.dirtyDevices.clear();
    this.cacheInvalidationEpoch += 1;
    this.deviceWriteEpoch.clear();
  }

  #getDeviceWriteEpoch(deviceId) {
    return {
      inv: this.cacheInvalidationEpoch,
      dev: this.deviceWriteEpoch.get(deviceId) || 0
    };
  }

  async init() {
    if (this.initialized) return;
    const { error } = await this.client.from('chitti_devices').select('device_id').limit(1);
    if (error) {
      throw new Error(`Supabase connection check failed: ${error.message}`);
    }
    this.initialized = true;
    this.logger.info('Connected to Supabase storage backend');
  }

  #serialized(bucket, fn) {
    const prev = this.queues[bucket] || Promise.resolve();
    const next = prev.then(fn, fn);
    this.queues[bucket] = next.catch(() => {});
    return next;
  }

  #mapDeviceFromRow(row) {
    if (!row) return null;
    return {
      deviceId: row.device_id,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      lastSeenMs: Number(row.last_seen_ms),
      heartbeatCount: row.heartbeat_count,
      status: row.status || {}
    };
  }

  #mapCommandFromRow(row) {
    return {
      id: row.id,
      deviceId: row.device_id,
      type: row.type,
      payload: row.payload || {},
      status: row.status,
      createdAt: row.created_at,
      deliveredAt: row.delivered_at,
      acknowledgedAt: row.acknowledged_at,
      deliveryCount: row.delivery_count || 0
    };
  }

  #mapCommandToRow(cmd) {
    return {
      id: cmd.id,
      device_id: cmd.deviceId,
      type: cmd.type,
      payload: cmd.payload || {},
      status: cmd.status,
      created_at: cmd.createdAt,
      delivered_at: cmd.deliveredAt || null,
      acknowledged_at: cmd.acknowledgedAt || null,
      delivery_count: cmd.deliveryCount || 0
    };
  }

  #mapEventFromRow(row) {
    const type = row.type;
    const isAlarm = row.is_alarm !== undefined ? Boolean(row.is_alarm) : type === 'ALARM';
    return {
      id: row.id,
      deviceId: row.device_id,
      title: row.title,
      type,
      date: row.event_date,
      time: row.event_time,
      description: row.description || '',
      personName: row.person_name || '',
      repeat: row.repeat_rule || 'NONE',
      reminderEnabled: Boolean(row.reminder_enabled),
      reminderMinutesBefore: row.reminder_minutes_before || 0,
      linkedReminderId: row.linked_reminder_id || null,
      isAlarm,
      animationPreset: row.animation_preset || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  #mapEventToRow(ev) {
    return {
      id: ev.id,
      device_id: ev.deviceId,
      title: ev.title,
      type: ev.type,
      event_date: ev.date,
      event_time: ev.time,
      description: ev.description || '',
      person_name: ev.personName || '',
      repeat_rule: ev.repeat || 'NONE',
      reminder_enabled: Boolean(ev.reminderEnabled),
      reminder_minutes_before: ev.reminderMinutesBefore || 0,
      linked_reminder_id: ev.linkedReminderId || null,
      is_alarm: Boolean(ev.isAlarm || ev.type === 'ALARM'),
      animation_preset: ev.animationPreset || null,
      created_at: ev.createdAt,
      updated_at: ev.updatedAt
    };
  }

  #mapReminderFromRow(row) {
    return normalizeReminderPersistenceFields({
      id: row.id,
      deviceId: row.device_id,
      title: row.title,
      message: row.message,
      type: row.type,
      startDate: row.start_date,
      startTime: row.start_time,
      endDate: row.end_date || null,
      repeatIntervalHours: row.repeat_interval_hours || 1,
      repeatDaysOfWeek: Array.isArray(row.repeat_days_of_week) ? row.repeat_days_of_week : [],
      enabled: Boolean(row.enabled),
      timezone: row.timezone || 'Asia/Kolkata',
      sourceEventId: row.source_event_id || null,
      triggerCount: row.trigger_count || 0,
      lastTriggeredAt: row.last_triggered_at || null,
      lastSlotKey: row.last_slot_key || null,
      lastCommandId: row.last_command_id || null,
      nextRunAt: row.next_run_at || null,
      persistentUntilTouch: row.persistent_until_touch !== undefined ? Boolean(row.persistent_until_touch) : true,
      priority: Number.isInteger(row.priority) ? row.priority : 2,
      displayState: row.display_state || 'IDLE',
      displayedAt: row.displayed_at || null,
      dismissedAt: row.dismissed_at || null,
      dismissSource: row.dismiss_source || null,
      lastDismissedSlot: row.last_dismissed_slot || null,
      snoozeUntil: row.snooze_until || null,
      expiresAt: row.expires_at || null,
      reminderCategory: row.reminder_category || 'CUSTOM',
      isAlarm: row.is_alarm !== undefined ? Boolean(row.is_alarm) : row.reminder_category === 'ALARM',
      animationPreset: row.animation_preset || null,
      dedupeKey: row.dedupe_key || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    });
  }

  #mapReminderToRow(raw) {
    const rem = normalizeReminderPersistenceFields(raw);
    return {
      id: rem.id,
      device_id: rem.deviceId,
      title: rem.title,
      message: rem.message,
      type: rem.type,
      start_date: rem.startDate,
      start_time: rem.startTime,
      end_date: rem.endDate || null,
      repeat_interval_hours: rem.repeatIntervalHours || 1,
      repeat_days_of_week: rem.repeatDaysOfWeek || [],
      enabled: Boolean(rem.enabled),
      timezone: rem.timezone || 'Asia/Kolkata',
      source_event_id: rem.sourceEventId || null,
      trigger_count: rem.triggerCount || 0,
      last_triggered_at: rem.lastTriggeredAt || null,
      last_slot_key: rem.lastSlotKey || null,
      last_command_id: rem.lastCommandId || null,
      next_run_at: rem.nextRunAt || null,
      persistent_until_touch: Boolean(rem.persistentUntilTouch),
      priority: rem.priority,
      display_state: rem.displayState,
      displayed_at: rem.displayedAt || null,
      dismissed_at: rem.dismissedAt || null,
      dismiss_source: rem.dismissSource || null,
      last_dismissed_slot: rem.lastDismissedSlot || null,
      snooze_until: rem.snoozeUntil || null,
      expires_at: rem.expiresAt || null,
      reminder_category: rem.reminderCategory,
      is_alarm: Boolean(rem.isAlarm),
      animation_preset: rem.animationPreset || null,
      dedupe_key: rem.dedupeKey || null,
      created_at: rem.createdAt,
      updated_at: rem.updatedAt
    };
  }

  #mapReminderLogFromRow(row) {
    return {
      id: row.id,
      deviceId: row.device_id,
      reminderId: row.reminder_id || null,
      title: row.title,
      commandId: row.command_id || null,
      slotKey: row.slot_key || null,
      triggeredAt: row.triggered_at,
      dismissedAt: row.dismissed_at || null,
      dismissSource: row.dismiss_source || null
    };
  }

  #mapHydrationFromRow(row) {
    if (!row) return null;
    return {
      deviceId: row.device_id,
      waterGoal: row.water_goal ?? 8,
      waterIntervalMinutes: row.water_interval_minutes ?? 60,
      waterStartHour: row.water_start_hour ?? 9,
      waterEndHour: row.water_end_hour ?? 21,
      waterCount: row.water_count ?? 0,
      waterDate: row.water_date || null,
      waterReminderEnabled: row.water_reminder_enabled !== undefined ? Boolean(row.water_reminder_enabled) : true,
      persistentUntilTouch: row.persistent_until_touch !== undefined ? Boolean(row.persistent_until_touch) : true,
      lastReminderSlot: row.last_reminder_slot || null,
      lastLoggedAt: row.last_logged_at || null,
      processedOpIds: Array.isArray(row.processed_op_ids) ? row.processed_op_ids : [],
      updatedAt: row.updated_at || null
    };
  }

  #mapHydrationToRow(state) {
    return {
      device_id: state.deviceId,
      water_goal: state.waterGoal,
      water_interval_minutes: state.waterIntervalMinutes,
      water_start_hour: state.waterStartHour,
      water_end_hour: state.waterEndHour,
      water_count: state.waterCount,
      water_date: state.waterDate || null,
      water_reminder_enabled: Boolean(state.waterReminderEnabled),
      persistent_until_touch: Boolean(state.persistentUntilTouch),
      last_reminder_slot: state.lastReminderSlot || null,
      last_logged_at: state.lastLoggedAt || null,
      processed_op_ids: Array.isArray(state.processedOpIds) ? state.processedOpIds : [],
      updated_at: state.updatedAt
    };
  }

  #diffCollection(currentList, nextList, mapper) {
    const prevById = new Map(currentList.map((item) => [item.id, item]));
    const nextIds = new Set(nextList.map((item) => item.id));
    const deletedIds = currentList.filter((item) => !nextIds.has(item.id)).map((item) => item.id);
    const changedRows = [];
    for (const item of nextList) {
      const prev = prevById.get(item.id);
      if (!prev || !rowsEqual(prev, item)) {
        changedRows.push(mapper(item));
      }
    }
    return { deletedIds, changedRows };
  }

  #significantDeviceChange(prev, next) {
    if (!prev || !prev.status || !next || !next.status) return true;
    const p = prev.status;
    const n = next.status;
    return (
      p.emotion !== n.emotion ||
      p.page !== n.page ||
      Boolean(p.sleeping) !== Boolean(n.sleeping) ||
      Boolean(p.nightNow) !== Boolean(n.nightNow) ||
      Boolean(p.wifiConnected) !== Boolean(n.wifiConnected) ||
      Boolean(p.touchActive) !== Boolean(n.touchActive) ||
      (p.activeMsg || '') !== (n.activeMsg || '') ||
      p.waterCount !== n.waterCount ||
      Boolean(p.mpuOK) !== Boolean(n.mpuOK) ||
      Boolean(p.weatherOK) !== Boolean(n.weatherOK) ||
      p.firmwareVersion !== n.firmwareVersion
    );
  }

  async #readWithCache({
    bucket,
    deviceId,
    ttlMs,
    refresh = false,
    throwOnError = false,
    forceRemote = false,
    fetchRemote,
    getWriteEpoch = null,
    reconcileRemote = null
  }) {
    const cacheMap = this.cache[bucket];
    const metaMap = this.cacheFetchedAt[bucket];
    const hasCached = cacheMap.has(deviceId);
    const fetchedAt = metaMap.get(deviceId) || 0;
    const isFresh = hasCached && ttlMs > 0 && (this.nowFn() - fetchedAt) < ttlMs;

    if (!refresh && !forceRemote && isFresh) {
      const cached = cacheMap.get(deviceId);
      return cached ? structuredClone(cached) : cached;
    }

    const inflightKey = `${bucket}:${deviceId}`;
    let reqPromise = forceRemote ? null : this.inflightReads.get(inflightKey);
    if (!reqPromise) {
      const epochAtStart = getWriteEpoch ? getWriteEpoch() : null;
      reqPromise = (async () => {
        const mapped = await measureAsync('db_read', fetchRemote);
        const cachedBefore = cacheMap.get(deviceId) || null;
        const epochNow = getWriteEpoch ? getWriteEpoch() : null;
        const invalidatedDuringRead = Boolean(
          epochAtStart && epochNow && epochAtStart.inv !== epochNow.inv
        );
        const writeOccurredDuringRead = Boolean(
          epochAtStart &&
          epochNow &&
          (invalidatedDuringRead || epochAtStart.dev !== epochNow.dev)
        );
        const effective = reconcileRemote
          ? reconcileRemote(mapped, cachedBefore, { invalidatedDuringRead, writeOccurredDuringRead })
          : mapped;
        if (!(invalidatedDuringRead && !cachedBefore && !forceRemote)) {
          cacheMap.set(deviceId, effective ? structuredClone(effective) : effective);
          metaMap.set(deviceId, this.nowFn());
        }
        return effective;
      })().finally(() => {
        if (!forceRemote && this.inflightReads.get(inflightKey) === reqPromise) {
          this.inflightReads.delete(inflightKey);
        }
      });
      if (!forceRemote) {
        this.inflightReads.set(inflightKey, reqPromise);
      }
    }

    try {
      const fresh = await reqPromise;
      return fresh ? structuredClone(fresh) : fresh;
    } catch (err) {
      if (!throwOnError && hasCached) {
        this.logger?.warn('Supabase read failed; returning cached fallback', {
          bucket,
          deviceId,
          error: err.message
        });
        const cached = cacheMap.get(deviceId);
        return cached ? structuredClone(cached) : cached;
      }
      throw err;
    }
  }

  async getDevice(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'devices',
      deviceId,
      ttlMs: this.ttls.deviceMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_devices')
          .select('*')
          .eq('device_id', deviceId)
          .maybeSingle();
        if (error) throw new Error(`Supabase getDevice error: ${error.message}`);
        return this.#mapDeviceFromRow(data);
      },
      getWriteEpoch: () => this.#getDeviceWriteEpoch(deviceId),
      reconcileRemote: (remoteRecord, cachedRecord, { writeOccurredDuringRead = false } = {}) => {
        if (forceRemote) {
          return remoteRecord;
        }
        const remoteStrictlyNewer = Boolean(
          remoteRecord &&
          cachedRecord &&
          (remoteRecord.lastSeenMs > cachedRecord.lastSeenMs ||
            remoteRecord.heartbeatCount > cachedRecord.heartbeatCount)
        );
        if (writeOccurredDuringRead) {
          if (!cachedRecord) {
            return remoteRecord;
          }
          if (remoteStrictlyNewer) {
            this.dirtyDevices.delete(deviceId);
            return remoteRecord;
          }
          return cachedRecord;
        }
        if (!this.dirtyDevices.has(deviceId) || !cachedRecord) {
          if (remoteStrictlyNewer) {
            this.dirtyDevices.delete(deviceId);
          }
          return remoteRecord;
        }
        if (!remoteRecord) {
          return cachedRecord;
        }
        if (remoteStrictlyNewer) {
          this.dirtyDevices.delete(deviceId);
          return remoteRecord;
        }
        return cachedRecord;
      }
    });
  }

  async upsertDevice(deviceId, updater) {
    return this.#serialized('devices', async () => {
      const hasCached = this.cache.devices.has(deviceId);
      const cachedCurrent = hasCached ? structuredClone(this.cache.devices.get(deviceId)) : null;
      const candidate = updater(cachedCurrent ? structuredClone(cachedCurrent) : null);
      const lastFlush = this.lastDeviceCloudSyncAt.get(deviceId) || 0;
      const nowMs = this.nowFn();
      const mustFlush = !hasCached || this.#significantDeviceChange(cachedCurrent, candidate) || (nowMs - lastFlush >= 2000);

      let updated = candidate;
      if (mustFlush) {
        // Reconcile remote row once before flush (eliminates redundant pre-SELECT when TTL expired)
        const remoteCurrent = await this.getDevice(deviceId, {
          refresh: true,
          throwOnError: true,
          forceRemote: true
        });
        let effectiveBase = cachedCurrent;
        if (remoteCurrent) {
          const remoteNewer =
            !cachedCurrent ||
            remoteCurrent.lastSeenMs > cachedCurrent.lastSeenMs ||
            remoteCurrent.heartbeatCount > cachedCurrent.heartbeatCount;
          if (remoteNewer) {
            effectiveBase = remoteCurrent;
          }
        }
        updated = effectiveBase === cachedCurrent
          ? candidate
          : updater(structuredClone(effectiveBase));

        const { error } = await measureAsync('db_write', () =>
          this.client
            .from('chitti_devices')
            .upsert({
              device_id: updated.deviceId,
              first_seen_at: updated.firstSeenAt,
              last_seen_at: updated.lastSeenAt,
              last_seen_ms: updated.lastSeenMs,
              heartbeat_count: updated.heartbeatCount,
              status: updated.status,
              updated_at: new Date(nowMs).toISOString()
            }, { onConflict: 'device_id' })
        );
        if (error) throw new Error(`Supabase upsertDevice error: ${error.message}`);
        this.lastDeviceCloudSyncAt.set(deviceId, nowMs);
        this.dirtyDevices.delete(deviceId);
      } else {
        this.dirtyDevices.add(deviceId);
      }

      this.cache.devices.set(deviceId, structuredClone(updated));
      this.cacheFetchedAt.devices.set(deviceId, nowMs);
      this.deviceWriteEpoch.set(deviceId, (this.deviceWriteEpoch.get(deviceId) || 0) + 1);
      return structuredClone(updated);
    });
  }

  async getDeviceCommands(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'commands',
      deviceId,
      ttlMs: this.ttls.commandMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_commands')
          .select('*')
          .eq('device_id', deviceId)
          .order('created_at', { ascending: true });
        if (error) throw new Error(`Supabase getDeviceCommands error: ${error.message}`);
        return (data || []).map((r) => this.#mapCommandFromRow(r));
      }
    });
  }

  async getDeviceCommandById(deviceId, commandId, { refresh = false } = {}) {
    const cacheMap = this.cache.commands;
    const fetchedAt = this.cacheFetchedAt.commands.get(deviceId) || 0;
    const hasCached = cacheMap.has(deviceId);
    const isFresh = hasCached && this.ttls.commandMs > 0 && (this.nowFn() - fetchedAt) < this.ttls.commandMs;

    if (!refresh && isFresh) {
      const list = cacheMap.get(deviceId) || [];
      const cachedMatch = list.find((c) => c.id === commandId) || null;
      if (cachedMatch) {
        return structuredClone(cachedMatch);
      }
    }

    const { data, error } = await measureAsync('db_read', () =>
      this.client
        .from('chitti_commands')
        .select('*')
        .eq('device_id', deviceId)
        .eq('id', commandId)
        .maybeSingle()
    );
    if (error) throw new Error(`Supabase getDeviceCommandById error: ${error.message}`);
    if (!data) return null;

    const mapped = this.#mapCommandFromRow(data);
    if (cacheMap.has(deviceId)) {
      const list = cacheMap.get(deviceId) || [];
      const idx = list.findIndex((c) => c.id === commandId);
      if (idx >= 0) {
        list[idx] = structuredClone(mapped);
      }
    }
    return mapped;
  }

  async insertDeviceCommand(deviceId, command, pruneFn = null) {
    return this.#serialized('commands', async () => {
      const row = this.#mapCommandToRow(command);
      const { error } = await measureAsync('db_write', () =>
        this.client
          .from('chitti_commands')
          .insert(row)
      );
      if (error) throw new Error(`Supabase insertDeviceCommand error: ${error.message}`);

      const nowMs = this.nowFn();
      if (this.cache.commands.has(deviceId)) {
        const currentList = this.cache.commands.get(deviceId) || [];
        const appended = [...currentList, structuredClone(command)];
        let nextList = appended;
        if (pruneFn) {
          const prevIds = new Set(appended.map((c) => c.id));
          nextList = pruneFn(appended);
          const keptIds = new Set(nextList.map((c) => c.id));
          const prunedIds = [...prevIds].filter((id) => !keptIds.has(id));
          if (prunedIds.length > 0) {
            const { error: delErr } = await measureAsync('db_write', () =>
              this.client
                .from('chitti_commands')
                .delete()
                .in('id', prunedIds)
            );
            if (delErr) throw new Error(`Supabase prune commands error: ${delErr.message}`);
          }
        }
        this.cache.commands.set(deviceId, structuredClone(nextList));
        this.cacheFetchedAt.commands.set(deviceId, nowMs);
      }

      return structuredClone(command);
    });
  }

  async acknowledgeDeviceCommands(deviceId, commandIds, nowIso) {
    return this.#serialized('commands', async () => {
      const uniqueIds = [...new Set(commandIds || [])];
      if (uniqueIds.length === 0) {
        return { acknowledged: [], alreadyAcknowledged: [], notFound: [] };
      }

      // Fast targeted PK path for single-command ACK (avoids scanning all 100 command rows)
      let matchedRows;
      if (uniqueIds.length === 1) {
        const targetId = uniqueIds[0];
        const { data, error } = await measureAsync('db_read', () =>
          this.client
            .from('chitti_commands')
            .select('*')
            .eq('device_id', deviceId)
            .eq('id', targetId)
            .maybeSingle()
        );
        if (error) throw new Error(`Supabase acknowledge read error: ${error.message}`);
        matchedRows = data ? [this.#mapCommandFromRow(data)] : [];
      } else {
        const allRemote = await this.getDeviceCommands(deviceId, {
          refresh: true,
          throwOnError: true,
          forceRemote: true
        });
        const idSet = new Set(uniqueIds);
        matchedRows = allRemote.filter((c) => idSet.has(c.id));
      }

      const byId = new Map(matchedRows.map((c) => [c.id, c]));
      const acknowledged = [];
      const alreadyAcknowledged = [];
      const notFound = [];
      const updatedCommands = [];

      for (const id of uniqueIds) {
        const existing = byId.get(id);
        if (!existing || existing.deviceId !== deviceId) {
          notFound.push(id);
          continue;
        }
        if (existing.status === 'ACKNOWLEDGED') {
          alreadyAcknowledged.push(id);
          continue;
        }
        const acked = {
          ...existing,
          status: 'ACKNOWLEDGED',
          acknowledgedAt: nowIso
        };
        acknowledged.push(id);
        updatedCommands.push(acked);
      }

      if (updatedCommands.length > 0) {
        const tableBuilder = this.client.from('chitti_commands');
        if (typeof tableBuilder.update === 'function') {
          const { error: updErr } = await measureAsync('db_write', () =>
            this.client
              .from('chitti_commands')
              .update({
                status: 'ACKNOWLEDGED',
                acknowledged_at: nowIso
              })
              .eq('device_id', deviceId)
              .in('id', acknowledged)
              .neq('status', 'ACKNOWLEDGED')
          );
          if (updErr) throw new Error(`Supabase update ACK error: ${updErr.message}`);
        } else {
          const rows = updatedCommands.map((c) => this.#mapCommandToRow(c));
          const { error: upErr } = await measureAsync('db_write', () =>
            this.client
              .from('chitti_commands')
              .upsert(rows, { onConflict: 'id' })
          );
          if (upErr) throw new Error(`Supabase upsert ACK error: ${upErr.message}`);
        }

        if (this.cache.commands.has(deviceId)) {
          const list = this.cache.commands.get(deviceId) || [];
          const ackMap = new Map(updatedCommands.map((c) => [c.id, c]));
          const nextList = list.map((c) => (ackMap.has(c.id) ? structuredClone(ackMap.get(c.id)) : c));
          this.cache.commands.set(deviceId, nextList);
          this.cacheFetchedAt.commands.set(deviceId, this.nowFn());
        }
      }

      return { acknowledged, alreadyAcknowledged, notFound };
    });
  }

  async mutateDeviceCommands(deviceId, mutator) {
    return this.#serialized('commands', async () => {
      const current = await this.getDeviceCommands(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const workingCopy = structuredClone(current);
      const { nextList, result } = mutator(workingCopy);

      const { deletedIds, changedRows } = this.#diffCollection(
        current,
        nextList,
        (c) => this.#mapCommandToRow(c)
      );

      if (deletedIds.length > 0) {
        const { error: delErr } = await measureAsync('db_write', () =>
          this.client
            .from('chitti_commands')
            .delete()
            .in('id', deletedIds)
        );
        if (delErr) throw new Error(`Supabase delete commands error: ${delErr.message}`);
      }

      if (changedRows.length > 0) {
        const { error: upErr } = await measureAsync('db_write', () =>
          this.client
            .from('chitti_commands')
            .upsert(changedRows, { onConflict: 'id' })
        );
        if (upErr) throw new Error(`Supabase upsert commands error: ${upErr.message}`);
      }

      this.cache.commands.set(deviceId, structuredClone(nextList));
      this.cacheFetchedAt.commands.set(deviceId, this.nowFn());
      return structuredClone(result);
    });
  }

  async getEvents(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'events',
      deviceId,
      ttlMs: this.ttls.scheduleMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_calendar_events')
          .select('*')
          .eq('device_id', deviceId)
          .order('event_date', { ascending: true });
        if (error) throw new Error(`Supabase getEvents error: ${error.message}`);
        return (data || []).map((r) => this.#mapEventFromRow(r));
      }
    });
  }

  async mutateEvents(deviceId, mutator) {
    return this.#serialized('events', async () => {
      const current = await this.getEvents(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const workingCopy = structuredClone(current);
      const { nextList, result } = mutator(workingCopy);

      const { deletedIds, changedRows } = this.#diffCollection(
        current,
        nextList,
        (e) => this.#mapEventToRow(e)
      );

      if (deletedIds.length > 0) {
        const { error: delErr } = await this.client
          .from('chitti_calendar_events')
          .delete()
          .in('id', deletedIds);
        if (delErr) throw new Error(`Supabase delete events error: ${delErr.message}`);
      }

      if (changedRows.length > 0) {
        await this.#upsertWithOptionalColumnFallback(
          'chitti_calendar_events',
          changedRows,
          { onConflict: 'id' },
          'upsert events'
        );
      }

      this.cache.events.set(deviceId, structuredClone(nextList));
      this.cacheFetchedAt.events.set(deviceId, this.nowFn());
      return structuredClone(result);
    });
  }

  async getReminders(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'reminders',
      deviceId,
      ttlMs: this.ttls.scheduleMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_reminders')
          .select('*')
          .eq('device_id', deviceId);
        if (error) throw new Error(`Supabase getReminders error: ${error.message}`);
        return (data || []).map((r) => this.#mapReminderFromRow(r));
      }
    });
  }

  async mutateReminders(deviceId, mutator) {
    return this.#serialized('reminders', async () => {
      const current = await this.getReminders(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const workingCopy = structuredClone(current);
      const { nextList, result } = mutator(workingCopy);

      const { deletedIds, changedRows } = this.#diffCollection(
        current,
        nextList,
        (r) => this.#mapReminderToRow(r)
      );

      if (deletedIds.length > 0) {
        const { error: delErr } = await this.client
          .from('chitti_reminders')
          .delete()
          .in('id', deletedIds);
        if (delErr) throw new Error(`Supabase delete reminders error: ${delErr.message}`);
      }

      if (changedRows.length > 0) {
        await this.#upsertWithOptionalColumnFallback(
          'chitti_reminders',
          changedRows,
          { onConflict: 'id' },
          'upsert reminders'
        );
      }

      this.cache.reminders.set(deviceId, structuredClone(nextList));
      this.cacheFetchedAt.reminders.set(deviceId, this.nowFn());
      return structuredClone(result);
    });
  }

  async listReminderDeviceIds() {
    const { data, error } = await this.client
      .from('chitti_reminders')
      .select('device_id');
    if (error) throw new Error(`Supabase listReminderDeviceIds error: ${error.message}`);
    return [...new Set((data || []).map((r) => r.device_id))];
  }

  async appendReminderLog(deviceId, entry) {
    return this.#serialized('reminderLogs', async () => {
      await this.#upsertWithOptionalColumnFallback(
        'chitti_reminder_logs',
        [{
          id: entry.id,
          device_id: deviceId,
          reminder_id: entry.reminderId || null,
          title: entry.title,
          command_id: entry.commandId || null,
          slot_key: entry.slotKey || null,
          triggered_at: entry.triggeredAt,
          dismissed_at: entry.dismissedAt || null,
          dismiss_source: entry.dismissSource || null
        }],
        { onConflict: 'id', ignoreDuplicates: true },
        'appendReminderLog'
      );

      if (this.cache.reminderLogs.has(deviceId)) {
        const currentLogs = this.cache.reminderLogs.get(deviceId) || [];
        const nextLogs = [structuredClone(entry), ...currentLogs.filter((l) => l.id !== entry.id)].slice(0, 50);
        this.cache.reminderLogs.set(deviceId, nextLogs);
        this.cacheFetchedAt.reminderLogs.set(deviceId, this.nowFn());
      }
      return structuredClone(entry);
    });
  }

  async createPersistentReminder(deviceId, reminder, options = {}) {
    return this.mutateReminders(deviceId, (list) =>
      applyCreatePersistentReminder(list, deviceId, reminder, options)
    );
  }

  async updateReminderDisplayState(deviceId, reminderId, patch) {
    return this.mutateReminders(deviceId, (list) =>
      applyUpdateReminderDisplayState(list, reminderId, patch)
    );
  }

  async recordReminderDismissal(deviceId, reminderId, dismissal = {}) {
    const { returnMeta = false, ...dismissOpts } = dismissal || {};
    let meta = { deduplicated: false, stale: false };
    const updated = await this.mutateReminders(deviceId, (list) => {
      const applied = applyRecordReminderDismissal(list, reminderId, dismissOpts);
      meta = { deduplicated: Boolean(applied.deduplicated), stale: Boolean(applied.stale) };
      return applied;
    });

    if (!meta.stale) {
      await this.#serialized('reminderLogs', async () => {
        const effectiveSlot = updated.lastDismissedSlot || updated.lastSlotKey || null;
        const logTable = this.client.from('chitti_reminder_logs');
        if (typeof logTable.update === 'function') {
          let query = logTable
            .update({
              dismissed_at: updated.dismissedAt,
              dismiss_source: updated.dismissSource
            })
            .eq('device_id', deviceId)
            .eq('reminder_id', reminderId);
          if (effectiveSlot) {
            query = query.eq('slot_key', effectiveSlot);
          }
          const { error } = await measureAsync('db_write', () => query);
          if (error) {
            const missingCol = this.#extractMissingOptionalColumn(error.message);
            if (missingCol) {
              const warnTag = `chitti_reminder_logs.${missingCol}`;
              if (!this.schemaWarnings.has(warnTag)) {
                this.schemaWarnings.add(warnTag);
                this.logger?.warn('Supabase reminder log column missing (run migration 005); skipping log dismissal update', {
                  column: missingCol
                });
              }
            } else {
              throw new Error(`Supabase update reminder log dismissal error: ${error.message}`);
            }
          }
        }

        if (this.cache.reminderLogs.has(deviceId)) {
          const currentLogs = this.cache.reminderLogs.get(deviceId) || [];
          const nextLogs = currentLogs.map((entry) => {
            if (entry.reminderId !== reminderId) return entry;
            if (effectiveSlot && entry.slotKey && entry.slotKey !== effectiveSlot) return entry;
            return {
              ...entry,
              dismissedAt: updated.dismissedAt,
              dismissSource: updated.dismissSource
            };
          });
          this.cache.reminderLogs.set(deviceId, nextLogs);
        }
      });
    }

    if (returnMeta) {
      return { reminder: updated, ...meta };
    }
    return updated;
  }

  async getActiveReminderState(deviceId, options = {}) {
    const reminders = await this.getReminders(deviceId, options);
    return buildActiveReminderSummary(reminders);
  }

  async getQueuedReminders(deviceId, { includeDisplayed = false, ...options } = {}) {
    const reminders = await this.getReminders(deviceId, options);
    const states = includeDisplayed ? new Set(['DISPLAYED', 'QUEUED']) : new Set(['QUEUED']);
    return sortQueuedReminders(reminders.filter((r) => states.has(r.displayState)));
  }

  async snoozeReminder(deviceId, reminderId, snoozeOptions) {
    return this.mutateReminders(deviceId, (list) =>
      applySnoozeReminder(list, reminderId, snoozeOptions)
    );
  }

  async expireReminder(deviceId, reminderId, expireOptions = {}) {
    return this.mutateReminders(deviceId, (list) =>
      applyExpireReminder(list, reminderId, expireOptions)
    );
  }

  async getSchedules(deviceId, { refresh = false, throwOnError = false } = {}) {
    const [calendarEvents, reminders, reminderLogs] = await Promise.all([
      this.getEvents(deviceId, { refresh, throwOnError }),
      this.getReminders(deviceId, { refresh, throwOnError }),
      this.#readWithCache({
        bucket: 'reminderLogs',
        deviceId,
        ttlMs: this.ttls.scheduleMs,
        refresh,
        throwOnError,
        fetchRemote: async () => {
          const logsRes = await this.client
            .from('chitti_reminder_logs')
            .select('*')
            .eq('device_id', deviceId)
            .order('triggered_at', { ascending: false })
            .limit(50);
          if (logsRes.error) throw new Error(`Supabase getSchedules logs error: ${logsRes.error.message}`);
          return (logsRes.data || []).map((r) => this.#mapReminderLogFromRow(r));
        }
      })
    ]);

    return {
      calendarEvents,
      reminders,
      reminderLogs
    };
  }

  async getSettings(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'settings',
      deviceId,
      ttlMs: this.ttls.settingsMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_dashboard_settings')
          .select('*')
          .eq('device_id', deviceId)
          .maybeSingle();
        if (error) throw new Error(`Supabase getSettings error: ${error.message}`);
        return data ? { deviceId: data.device_id, ...(data.settings || {}), updatedAt: data.updated_at } : null;
      }
    });
  }

  async upsertSettings(deviceId, updater) {
    return this.#serialized('settings', async () => {
      const current = await this.getSettings(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const updated = updater(current);
      const updatedAt = new Date().toISOString();
      const { deviceId: _d, updatedAt: _u, ...settingsBody } = updated || {};
      const { error } = await this.client
        .from('chitti_dashboard_settings')
        .upsert({
          device_id: deviceId,
          settings: settingsBody,
          updated_at: updatedAt
        }, { onConflict: 'device_id' });
      if (error) throw new Error(`Supabase upsertSettings error: ${error.message}`);
      const stored = { deviceId, ...settingsBody, updatedAt };
      this.cache.settings.set(deviceId, structuredClone(stored));
      this.cacheFetchedAt.settings.set(deviceId, this.nowFn());
      return stored;
    });
  }

  async getHydrationState(deviceId, { refresh = false, throwOnError = false, forceRemote = false } = {}) {
    return this.#readWithCache({
      bucket: 'hydration',
      deviceId,
      ttlMs: this.ttls.hydrationMs,
      refresh,
      throwOnError,
      forceRemote,
      fetchRemote: async () => {
        const { data, error } = await this.client
          .from('chitti_hydration_state')
          .select('*')
          .eq('device_id', deviceId)
          .maybeSingle();
        if (error) {
          if (this.#isMissingTableError(error.message, 'chitti_hydration_state')) {
            const warnTag = 'chitti_hydration_state.missing_table';
            if (!this.schemaWarnings.has(warnTag)) {
              this.schemaWarnings.add(warnTag);
              this.logger?.warn('Supabase table chitti_hydration_state missing (run migration 005); using default hydration state');
            }
            return null;
          }
          throw new Error(`Supabase getHydrationState error: ${error.message}`);
        }
        return this.#mapHydrationFromRow(data);
      }
    });
  }

  async saveHydrationConfig(deviceId, configPatch) {
    return this.#serialized('hydration', async () => {
      const current = await this.getHydrationState(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const nowIso = new Date(this.nowFn()).toISOString();
      const updated = applyHydrationConfigUpdate(current, deviceId, configPatch, nowIso);
      await this.#upsertWithOptionalColumnFallback(
        'chitti_hydration_state',
        [this.#mapHydrationToRow(updated)],
        { onConflict: 'device_id' },
        'saveHydrationConfig'
      );
      this.cache.hydration.set(deviceId, structuredClone(updated));
      this.cacheFetchedAt.hydration.set(deviceId, this.nowFn());
      return structuredClone(updated);
    });
  }

  async updateDailyWaterIntake(deviceId, intakePatch) {
    return this.#serialized('hydration', async () => {
      const current = await this.getHydrationState(deviceId, {
        refresh: true,
        throwOnError: true,
        forceRemote: true
      });
      const nowIso = new Date(this.nowFn()).toISOString();
      const { _deduplicatedOp, ...cleanUpdated } = applyDailyWaterIntakeUpdate(current, deviceId, intakePatch, nowIso);
      if (!_deduplicatedOp) {
        await this.#upsertWithOptionalColumnFallback(
          'chitti_hydration_state',
          [this.#mapHydrationToRow(cleanUpdated)],
          { onConflict: 'device_id' },
          'updateDailyWaterIntake'
        );
      }
      this.cache.hydration.set(deviceId, structuredClone(cleanUpdated));
      this.cacheFetchedAt.hydration.set(deviceId, this.nowFn());
      return {
        ...structuredClone(cleanUpdated),
        deduplicatedOp: Boolean(_deduplicatedOp)
      };
    });
  }
}

module.exports = { SupabaseStorageService };
