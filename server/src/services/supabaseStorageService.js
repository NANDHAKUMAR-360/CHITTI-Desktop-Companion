const https = require('https');
const { createClient } = require('@supabase/supabase-js');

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

  return function ipv4Fetch(input, init = {}) {
    return new Promise((resolve, reject) => {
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
          resolve(new Response(noBodyStatus ? null : buf, {
            status: res.statusCode,
            statusText: res.statusMessage,
            headers: res.headers
          }));
        });
      });

      if (init.signal) {
        if (init.signal.aborted) {
          req.destroy(new Error('Request aborted'));
          return;
        }
        const onAbort = () => req.destroy(new Error('Request aborted'));
        init.signal.addEventListener('abort', onAbort, { once: true });
        req.on('close', () => init.signal.removeEventListener('abort', onAbort));
      }

      req.on('timeout', () => req.destroy(new Error('Supabase HTTPS request timeout')));
      req.on('error', reject);

      if (init.body !== undefined && init.body !== null) {
        req.write(typeof init.body === 'string' || Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body));
      }
      req.end();
    });
  };
}

/**
 * Supabase PostgreSQL storage adapter implementing the same async interface
 * as JsonStorageService. Uses SUPABASE_SERVICE_ROLE_KEY exclusively on backend.
 * Uses per-table queues, differential row upserts, IPv4 keep-alive transport,
 * and write-through caching so 350ms ESP32 syncs remain fast over HTTPS.
 */
class SupabaseStorageService {
  constructor({ url, serviceRoleKey, logger, client = null }) {
    this.url = url;
    this.logger = logger;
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
      settings: Promise.resolve()
    };
    this.initialized = false;
    this.lastDeviceCloudSyncAt = new Map();
    this.cache = {
      devices: new Map(),
      commands: new Map(),
      events: new Map(),
      reminders: new Map(),
      reminderLogs: new Map(),
      settings: new Map()
    };
  }

  getType() {
    return 'supabase';
  }

  invalidateCache() {
    this.cache.devices.clear();
    this.cache.commands.clear();
    this.cache.events.clear();
    this.cache.reminders.clear();
    this.cache.reminderLogs.clear();
    this.cache.settings.clear();
    this.lastDeviceCloudSyncAt.clear();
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
    return {
      id: row.id,
      deviceId: row.device_id,
      title: row.title,
      type: row.type,
      date: row.event_date,
      time: row.event_time,
      description: row.description || '',
      personName: row.person_name || '',
      repeat: row.repeat_rule || 'NONE',
      reminderEnabled: Boolean(row.reminder_enabled),
      reminderMinutesBefore: row.reminder_minutes_before || 0,
      linkedReminderId: row.linked_reminder_id || null,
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
      created_at: ev.createdAt,
      updated_at: ev.updatedAt
    };
  }

  #mapReminderFromRow(row) {
    return {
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
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  #mapReminderToRow(rem) {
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
      triggeredAt: row.triggered_at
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
      p.waterCount !== n.waterCount ||
      Boolean(p.mpuOK) !== Boolean(n.mpuOK) ||
      Boolean(p.weatherOK) !== Boolean(n.weatherOK) ||
      p.firmwareVersion !== n.firmwareVersion
    );
  }

  async getDevice(deviceId, { refresh = false } = {}) {
    if (!refresh && this.cache.devices.has(deviceId)) {
      const cached = this.cache.devices.get(deviceId);
      return cached ? structuredClone(cached) : null;
    }
    const { data, error } = await this.client
      .from('chitti_devices')
      .select('*')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getDevice error: ${error.message}`);
    const mapped = this.#mapDeviceFromRow(data);
    this.cache.devices.set(deviceId, mapped ? structuredClone(mapped) : null);
    return mapped;
  }

  async upsertDevice(deviceId, updater) {
    return this.#serialized('devices', async () => {
      const current = await this.getDevice(deviceId);
      const updated = updater(current);
      const lastFlush = this.lastDeviceCloudSyncAt.get(deviceId) || 0;
      const nowMs = Date.now();
      const mustFlush = this.#significantDeviceChange(current, updated) || (nowMs - lastFlush >= 2000);

      if (mustFlush) {
        const { error } = await this.client
          .from('chitti_devices')
          .upsert({
            device_id: updated.deviceId,
            first_seen_at: updated.firstSeenAt,
            last_seen_at: updated.lastSeenAt,
            last_seen_ms: updated.lastSeenMs,
            heartbeat_count: updated.heartbeatCount,
            status: updated.status,
            updated_at: new Date().toISOString()
          }, { onConflict: 'device_id' });
        if (error) throw new Error(`Supabase upsertDevice error: ${error.message}`);
        this.lastDeviceCloudSyncAt.set(deviceId, nowMs);
      }

      this.cache.devices.set(deviceId, structuredClone(updated));
      return structuredClone(updated);
    });
  }

  async getDeviceCommands(deviceId, { refresh = false } = {}) {
    if (!refresh && this.cache.commands.has(deviceId)) {
      return structuredClone(this.cache.commands.get(deviceId));
    }
    const { data, error } = await this.client
      .from('chitti_commands')
      .select('*')
      .eq('device_id', deviceId)
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getDeviceCommands error: ${error.message}`);
    const mapped = (data || []).map((r) => this.#mapCommandFromRow(r));
    this.cache.commands.set(deviceId, structuredClone(mapped));
    return mapped;
  }

  async mutateDeviceCommands(deviceId, mutator) {
    return this.#serialized('commands', async () => {
      const current = await this.getDeviceCommands(deviceId);
      const workingCopy = structuredClone(current);
      const { nextList, result } = mutator(workingCopy);

      const { deletedIds, changedRows } = this.#diffCollection(
        current,
        nextList,
        (c) => this.#mapCommandToRow(c)
      );

      if (deletedIds.length > 0) {
        const { error: delErr } = await this.client
          .from('chitti_commands')
          .delete()
          .in('id', deletedIds);
        if (delErr) throw new Error(`Supabase delete commands error: ${delErr.message}`);
      }

      if (changedRows.length > 0) {
        const { error: upErr } = await this.client
          .from('chitti_commands')
          .upsert(changedRows, { onConflict: 'id' });
        if (upErr) throw new Error(`Supabase upsert commands error: ${upErr.message}`);
      }

      this.cache.commands.set(deviceId, structuredClone(nextList));
      return structuredClone(result);
    });
  }

  async getEvents(deviceId, { refresh = false } = {}) {
    if (!refresh && this.cache.events.has(deviceId)) {
      return structuredClone(this.cache.events.get(deviceId));
    }
    const { data, error } = await this.client
      .from('chitti_calendar_events')
      .select('*')
      .eq('device_id', deviceId)
      .order('event_date', { ascending: true });
    if (error) throw new Error(`Supabase getEvents error: ${error.message}`);
    const mapped = (data || []).map((r) => this.#mapEventFromRow(r));
    this.cache.events.set(deviceId, structuredClone(mapped));
    return mapped;
  }

  async mutateEvents(deviceId, mutator) {
    return this.#serialized('events', async () => {
      const current = await this.getEvents(deviceId);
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
        const { error: upErr } = await this.client
          .from('chitti_calendar_events')
          .upsert(changedRows, { onConflict: 'id' });
        if (upErr) throw new Error(`Supabase upsert events error: ${upErr.message}`);
      }

      this.cache.events.set(deviceId, structuredClone(nextList));
      return structuredClone(result);
    });
  }

  async getReminders(deviceId, { refresh = false } = {}) {
    if (!refresh && this.cache.reminders.has(deviceId)) {
      return structuredClone(this.cache.reminders.get(deviceId));
    }
    const { data, error } = await this.client
      .from('chitti_reminders')
      .select('*')
      .eq('device_id', deviceId);
    if (error) throw new Error(`Supabase getReminders error: ${error.message}`);
    const mapped = (data || []).map((r) => this.#mapReminderFromRow(r));
    this.cache.reminders.set(deviceId, structuredClone(mapped));
    return mapped;
  }

  async mutateReminders(deviceId, mutator) {
    return this.#serialized('reminders', async () => {
      const current = await this.getReminders(deviceId);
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
        const { error: upErr } = await this.client
          .from('chitti_reminders')
          .upsert(changedRows, { onConflict: 'id' });
        if (upErr) throw new Error(`Supabase upsert reminders error: ${upErr.message}`);
      }

      this.cache.reminders.set(deviceId, structuredClone(nextList));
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
      const { error } = await this.client
        .from('chitti_reminder_logs')
        .upsert({
          id: entry.id,
          device_id: deviceId,
          reminder_id: entry.reminderId || null,
          title: entry.title,
          command_id: entry.commandId || null,
          slot_key: entry.slotKey || null,
          triggered_at: entry.triggeredAt
        }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw new Error(`Supabase appendReminderLog error: ${error.message}`);

      const currentLogs = this.cache.reminderLogs.get(deviceId) || [];
      const nextLogs = [structuredClone(entry), ...currentLogs.filter((l) => l.id !== entry.id)].slice(0, 50);
      this.cache.reminderLogs.set(deviceId, nextLogs);
      return structuredClone(entry);
    });
  }

  async getSchedules(deviceId, { refresh = false } = {}) {
    const [calendarEvents, reminders] = await Promise.all([
      this.getEvents(deviceId, { refresh }),
      this.getReminders(deviceId, { refresh })
    ]);

    let reminderLogs;
    if (!refresh && this.cache.reminderLogs.has(deviceId)) {
      reminderLogs = structuredClone(this.cache.reminderLogs.get(deviceId));
    } else {
      const logsRes = await this.client
        .from('chitti_reminder_logs')
        .select('*')
        .eq('device_id', deviceId)
        .order('triggered_at', { ascending: false })
        .limit(50);
      if (logsRes.error) throw new Error(`Supabase getSchedules logs error: ${logsRes.error.message}`);
      reminderLogs = (logsRes.data || []).map((r) => this.#mapReminderLogFromRow(r));
      this.cache.reminderLogs.set(deviceId, structuredClone(reminderLogs));
    }

    return {
      calendarEvents,
      reminders,
      reminderLogs
    };
  }

  async getSettings(deviceId, { refresh = false } = {}) {
    if (!refresh && this.cache.settings.has(deviceId)) {
      const cached = this.cache.settings.get(deviceId);
      return cached ? structuredClone(cached) : null;
    }
    const { data, error } = await this.client
      .from('chitti_dashboard_settings')
      .select('*')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw new Error(`Supabase getSettings error: ${error.message}`);
    const mapped = data ? { deviceId: data.device_id, ...(data.settings || {}), updatedAt: data.updated_at } : null;
    this.cache.settings.set(deviceId, mapped ? structuredClone(mapped) : null);
    return mapped;
  }

  async upsertSettings(deviceId, updater) {
    return this.#serialized('settings', async () => {
      const current = await this.getSettings(deviceId);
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
      return stored;
    });
  }
}

module.exports = { SupabaseStorageService };
