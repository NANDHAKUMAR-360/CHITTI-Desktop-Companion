const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { loadConfig } = require('../src/config/config');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { inspectAndNormalizeState } = require('../scripts/migrateJsonToSupabase');
const { createCommandService } = require('../src/services/commandService');
const { createDeviceService } = require('../src/services/deviceService');

function createInMemorySupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };

  let failNextUpsertTable = null;
  let failNextSelectTable = null;
  const selectCounts = new Map();

  function from(tableName) {
    const store = tables[tableName];
    if (!store) throw new Error(`Unknown table ${tableName}`);
    return {
      select() {
        const filters = [];
        let orderCol = null;
        let asc = true;
        let lim = null;
        const executeSelect = () => {
          selectCounts.set(tableName, (selectCounts.get(tableName) || 0) + 1);
          if (failNextSelectTable === tableName) {
            failNextSelectTable = null;
            return { data: null, error: { message: 'Simulated transient SELECT failure' } };
          }
          let rows = [...store.values()];
          for (const [col, val] of filters) {
            rows = rows.filter((r) => r[col] === val);
          }
          if (orderCol) {
            rows.sort((a, b) => {
              if (a[orderCol] === b[orderCol]) return 0;
              return asc ? (a[orderCol] < b[orderCol] ? -1 : 1) : (a[orderCol] > b[orderCol] ? -1 : 1);
            });
          }
          if (lim !== null) rows = rows.slice(0, lim);
          return { data: rows.map((r) => structuredClone(r)), error: null };
        };
        const chain = {
          eq(col, val) { filters.push([col, val]); return chain; },
          order(col, opts = {}) { orderCol = col; asc = opts.ascending !== false; return chain; },
          limit(n) { lim = n; return chain; },
          async maybeSingle() {
            const res = executeSelect();
            if (res.error) return res;
            return { data: res.data[0] || null, error: null };
          },
          then(resolve) {
            resolve(executeSelect());
          }
        };
        return chain;
      },
      async upsert(records, opts = {}) {
        if (failNextUpsertTable === tableName) {
          failNextUpsertTable = null;
          return { error: { message: 'Simulated transient DB failure' } };
        }
        const list = Array.isArray(records) ? records : [records];
        const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings')
          ? 'device_id'
          : 'id';
        for (const r of list) {
          if (opts.ignoreDuplicates && store.has(r[pk])) continue;
          store.set(r[pk], structuredClone(r));
        }
        return { error: null };
      },
      async insert(records) {
        const list = Array.isArray(records) ? records : [records];
        for (const r of list) store.set(r.id, structuredClone(r));
        return { error: null };
      },
      delete() {
        return {
          async in(col, ids) {
            for (const [key, row] of [...store.entries()]) {
              if (ids.includes(row[col])) store.delete(key);
            }
            return { error: null };
          }
        };
      }
    };
  }

  return {
    from,
    failNextUpsert(table) { failNextUpsertTable = table; },
    failNextSelect(table) { failNextSelectTable = table; },
    getSelectCount(table) { return selectCounts.get(table) || 0; },
    resetCounts() { selectCounts.clear(); }
  };
}

test('Stage 5: SupabaseStorageService CRUD, command lifecycle, restart persistence, cache rollback & RLS audit', async () => {
  assert.throws(() => loadConfig({
    deviceToken: 'test-device-token-1234',
    storageBackend: 'supabase',
    supabaseUrl: '',
    supabaseServiceRoleKey: ''
  }), /SUPABASE_URL/);

  const stubClient = createInMemorySupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const supa = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    logger,
    client: stubClient
  });

  await supa.init();
  assert.equal(supa.getType(), 'supabase');

  // 1. Device telemetry CRUD
  await supa.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: '2026-12-17T00:00:00.000Z',
    lastSeenAt: '2026-12-17T00:00:00.000Z',
    lastSeenMs: 1797465600000,
    heartbeatCount: 1,
    status: { emotion: 'HAPPY', sleeping: false, wifiConnected: true, firmwareVersion: '4.3.0' }
  }));
  const dev = await supa.getDevice('CHITTI_001');
  assert.equal(dev.status.emotion, 'HAPPY');
  assert.equal(dev.status.firmwareVersion, '4.3.0');

  // Failed remote write must not poison cache
  stubClient.failNextUpsert('chitti_devices');
  await assert.rejects(() => supa.upsertDevice('CHITTI_001', (cur) => ({
    ...cur,
    status: { ...cur.status, emotion: 'ANGRY' }
  })), /Simulated transient DB failure/);
  assert.equal((await supa.getDevice('CHITTI_001')).status.emotion, 'HAPPY');

  // 2. Command lifecycle PENDING -> DELIVERED -> ACKNOWLEDGED
  const cmdService = createCommandService({
    storage: supa,
    config: { maxCommandHistory: 100 },
    logger
  });
  const created = await cmdService.createCommand({
    deviceId: 'CHITTI_001',
    type: 'EMOTION',
    payload: { emotion: 'LOVE', durationMs: 3000, priority: 2 }
  });
  assert.equal(created.status, 'PENDING');

  const delivered = await cmdService.getPendingCommands('CHITTI_001', { markDelivered: true, deviceFormat: true });
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].id, created.id);

  const ack = await cmdService.acknowledgeCommands('CHITTI_001', [created.id]);
  assert.deepEqual(ack.acknowledged, [created.id]);
  assert.equal((await cmdService.getPendingCommands('CHITTI_001', { markDelivered: true })).length, 0);

  // 3. Calendar events, reminders, reminderLogs camelCase shape & settings CRUD
  const evtId = '11111111-1111-4111-8111-111111111111';
  const remId = '22222222-2222-4222-8222-222222222222';
  const logId = '33333333-3333-4333-8333-333333333333';

  await supa.mutateEvents('CHITTI_001', (list) => {
    list.push({
      id: evtId,
      deviceId: 'CHITTI_001',
      title: 'Test Event',
      type: 'PERSONAL',
      date: '2026-12-20',
      time: '10:00',
      repeat: 'NONE',
      reminderEnabled: true,
      reminderMinutesBefore: 10,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z'
    });
    return { nextList: list, result: list[0] };
  });

  await supa.mutateReminders('CHITTI_001', (list) => {
    list.push({
      id: remId,
      deviceId: 'CHITTI_001',
      title: 'Hydrate',
      message: 'Drink water',
      type: 'HOURLY',
      startDate: '2026-12-20',
      startTime: '09:30',
      repeatIntervalHours: 1,
      enabled: true,
      timezone: 'Asia/Kolkata',
      sourceEventId: evtId,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z'
    });
    return { nextList: list, result: list[0] };
  });

  await supa.appendReminderLog('CHITTI_001', {
    id: logId,
    deviceId: 'CHITTI_001',
    reminderId: remId,
    title: 'Hydrate',
    commandId: created.id,
    slotKey: '2026-12-20T09:30',
    triggeredAt: '2026-12-20T04:00:00.000Z'
  });
  // Idempotent duplicate reminder log insert
  await supa.appendReminderLog('CHITTI_001', {
    id: logId,
    deviceId: 'CHITTI_001',
    reminderId: remId,
    title: 'Hydrate',
    commandId: created.id,
    slotKey: '2026-12-20T09:30',
    triggeredAt: '2026-12-20T04:00:00.000Z'
  });

  await supa.upsertSettings('CHITTI_001', () => ({ introEnabled: false, timezone: 'Asia/Kolkata' }));

  // 4. Restart persistence: new instance reads everything cleanly from backend store
  const supaRestarted = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    logger,
    client: stubClient
  });
  await supaRestarted.init();
  const schedules = await supaRestarted.getSchedules('CHITTI_001', { refresh: true });
  assert.equal(schedules.calendarEvents.length, 1);
  assert.equal(schedules.reminders.length, 1);
  assert.equal(schedules.reminderLogs.length, 1);
  assert.equal(schedules.reminderLogs[0].reminderId, remId);
  assert.equal((await supaRestarted.getSettings('CHITTI_001')).introEnabled, false);

  // 5. Verify SQL migrations enable RLS and deny anon/authenticated on all 6 tables
  const sql1 = await fs.readFile(path.resolve(__dirname, '../supabase/migrations/001_initial_schema.sql'), 'utf8');
  const sql2 = await fs.readFile(path.resolve(__dirname, '../supabase/migrations/002_dashboard_settings_and_rls.sql'), 'utf8');
  const combinedSql = `${sql1}\n${sql2}`;
  for (const tbl of [
    'chitti_devices',
    'chitti_commands',
    'chitti_calendar_events',
    'chitti_reminders',
    'chitti_reminder_logs',
    'chitti_dashboard_settings'
  ]) {
    assert.ok(combinedSql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`));
    assert.ok(combinedSql.includes(`ON public.${tbl}`));
  }
});

test('Stage 5: JSON migration validator removes duplicate IDs and sanitizes pruned FK references', () => {
  const prepared = inspectAndNormalizeState({
    devices: {
      CHITTI_001: { deviceId: 'CHITTI_001', firstSeenAt: '2026-12-17T00:00:00Z', lastSeenAt: '2026-12-17T00:00:00Z', lastSeenMs: 1, heartbeatCount: 1, status: {} }
    },
    commands: {
      CHITTI_001: [
        { id: 'c1', type: 'EMOTION', status: 'ACKNOWLEDGED', createdAt: '2026-12-17T00:00:00Z' },
        { id: 'c1', type: 'EMOTION', status: 'ACKNOWLEDGED', createdAt: '2026-12-17T00:00:00Z' }
      ]
    },
    calendarEvents: { CHITTI_001: [] },
    reminders: {
      CHITTI_001: [
        { id: 'r1', title: 'Water', startDate: '2026-12-17', sourceEventId: 'deleted-evt', lastCommandId: 'pruned-cmd' }
      ]
    },
    reminderLogs: {
      CHITTI_001: [
        { id: 'l1', title: 'Water', triggeredAt: '2026-12-17T01:00:00Z', reminderId: 'r1', commandId: 'pruned-cmd' }
      ]
    }
  });

  assert.equal(prepared.summary.commands, 1);
  assert.equal(prepared.summary.duplicatesRemoved, 1);
  assert.equal(prepared.summary.sanitizedFkRefs, 1);
  assert.equal(prepared.remindersByDevice.CHITTI_001[0].sourceEventId, null);
  assert.equal(prepared.remindersByDevice.CHITTI_001[0].lastCommandId, null);
  assert.equal(prepared.logsByDevice.CHITTI_001[0].reminderId, 'r1');
  assert.equal(prepared.logsByDevice.CHITTI_001[0].commandId, null);
});

test('Stage 5 cross-instance cache sync: fresh device heartbeat visibility & offline threshold across instances', async () => {
  const stubClient = createInMemorySupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let nowMs = 1797537000000;

  const localStorage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });
  const renderStorage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });

  const cfg = { deviceOfflineThresholdMs: 10000, pollingIntervalMs: 350, maxCommandHistory: 100 };
  const localDeviceSvc = createDeviceService({ storage: localStorage, config: cfg, logger });
  const renderDeviceSvc = createDeviceService({ storage: renderStorage, config: cfg, logger });

  // Initial local heartbeat -> Render caches/reads fresh status
  await localDeviceSvc.recordHeartbeat({
    deviceId: 'CHITTI_001',
    emotion: 'HAPPY',
    sleeping: false,
    wifiConnected: true,
    firmwareVersion: '4.3.0',
    uptimeSec: 100
  });
  const initialRenderView = await renderDeviceSvc.getDeviceStatus('CHITTI_001');
  assert.equal(initialRenderView.online, true);
  assert.equal(initialRenderView.heartbeatCount, 1);

  // Local records a significant emotion change (flushes immediately); Render must see it without restart
  await localDeviceSvc.recordHeartbeat({
    deviceId: 'CHITTI_001',
    emotion: 'EXCITED',
    sleeping: false,
    wifiConnected: true,
    firmwareVersion: '4.3.0',
    uptimeSec: 105
  });
  const updatedRenderView = await renderDeviceSvc.getDeviceStatus('CHITTI_001');
  assert.equal(updatedRenderView.online, true);
  assert.equal(updatedRenderView.heartbeatCount, 2);
  assert.equal(updatedRenderView.status.emotion, 'EXCITED');

  // If Supabase stops receiving heartbeats beyond offlineThresholdMs, fresh read marks offline accurately
  const expiredRecord = await renderStorage.getDevice('CHITTI_001', { refresh: true });
  assert.equal(expiredRecord.heartbeatCount, 2);
  const olderMs = Date.now() - 15000;
  await stubClient.from('chitti_devices').upsert({
    device_id: 'CHITTI_001',
    first_seen_at: expiredRecord.firstSeenAt,
    last_seen_at: new Date(olderMs).toISOString(),
    last_seen_ms: olderMs,
    heartbeat_count: 2,
    status: expiredRecord.status,
    updated_at: new Date(olderMs).toISOString()
  });
  const offlineView = await renderDeviceSvc.getDeviceStatus('CHITTI_001');
  assert.equal(offlineView.online, false);
  assert.ok(offlineView.statusAgeMs >= 14000);
});

test('Stage 5 cross-instance cache sync: TTL expiration, coalesced reads, commands, schedules & settings', async () => {
  const stubClient = createInMemorySupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let nowMs = 1000000;

  const instanceA = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });
  const instanceB = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });

  // Prime instanceB caches when empty
  assert.deepEqual(await instanceB.getDeviceCommands('CHITTI_001'), []);
  assert.deepEqual(await instanceB.getEvents('CHITTI_001'), []);
  assert.deepEqual(await instanceB.getReminders('CHITTI_001'), []);
  assert.equal(await instanceB.getSettings('CHITTI_001'), null);

  // Instance A (Render) queues a command, creates an event/reminder, and updates settings
  const cmdSvcA = createCommandService({ storage: instanceA, config: { maxCommandHistory: 100 }, logger });
  const cmdSvcB = createCommandService({ storage: instanceB, config: { maxCommandHistory: 100 }, logger });

  const createdCmd = await cmdSvcA.createCommand({
    deviceId: 'CHITTI_001',
    type: 'EMOTION',
    payload: { emotion: 'CURIOUS', durationMs: 3000, priority: 2 }
  });

  const evtId = '44444444-4444-4444-8444-444444444444';
  await instanceA.mutateEvents('CHITTI_001', (list) => {
    list.push({
      id: evtId,
      deviceId: 'CHITTI_001',
      title: 'Render Event',
      type: 'PERSONAL',
      date: '2026-12-25',
      time: '12:00',
      repeat: 'NONE',
      reminderEnabled: false,
      reminderMinutesBefore: 0,
      createdAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z'
    });
    return { nextList: list, result: list[0] };
  });

  await instanceA.upsertSettings('CHITTI_001', () => ({ timezone: 'Asia/Kolkata', proactiveEnabled: false }));

  // Within TTL (< 1000ms), instanceB serves cached [] without hitting Supabase again
  stubClient.resetCounts();
  nowMs += 400;
  assert.equal((await cmdSvcB.getPendingCommands('CHITTI_001', { markDelivered: true })).length, 0);
  assert.equal(stubClient.getSelectCount('chitti_commands'), 0);

  // Once command TTL expires (>= 1000ms), concurrent reads coalesce to 1 SELECT and instanceB delivers command
  nowMs += 700;
  stubClient.resetCounts();
  const [bPending, bRecent] = await Promise.all([
    cmdSvcB.getPendingCommands('CHITTI_001', { markDelivered: false }),
    cmdSvcB.getRecentCommands('CHITTI_001', 10)
  ]);
  assert.equal(stubClient.getSelectCount('chitti_commands'), 1);
  assert.equal(bPending.length, 1);
  assert.equal(bRecent[0].id, createdCmd.id);

  // Instance B delivers & ACKs; Instance A immediately observes ACK via explicit { refresh: true }
  await cmdSvcB.getPendingCommands('CHITTI_001', { markDelivered: true, refresh: true });
  await cmdSvcB.acknowledgeCommands('CHITTI_001', [createdCmd.id]);
  const seenOnA = await cmdSvcA.getCommandById('CHITTI_001', createdCmd.id, { refresh: true });
  assert.equal(seenOnA.status, 'ACKNOWLEDGED');

  // Schedule & settings TTLs (< 5000ms stay cached; >= 5000ms refresh cleanly)
  assert.equal((await instanceB.getEvents('CHITTI_001')).length, 0);
  nowMs += 5000;
  assert.equal((await instanceB.getEvents('CHITTI_001')).length, 1);
  assert.equal((await instanceB.getSettings('CHITTI_001')).proactiveEnabled, false);
});

test('Stage 5 stale-write protection & transient DB read failure fallback', async () => {
  const stubClient = createInMemorySupabaseStub();
  const warnings = [];
  const logger = {
    info() {},
    warn(msg, meta) { warnings.push({ msg, meta }); },
    error() {},
    debug() {}
  };
  let nowMs = 2000000;

  const instanceA = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });
  const instanceB = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => nowMs
  });

  // Prime both instances with cmd1 + device heartbeat #1 + setting v1
  const cmdSvcA = createCommandService({ storage: instanceA, config: { maxCommandHistory: 100 }, logger });
  const cmdSvcB = createCommandService({ storage: instanceB, config: { maxCommandHistory: 100 }, logger });
  await cmdSvcA.createCommand({ deviceId: 'CHITTI_001', type: 'WAKE', payload: {} });
  await cmdSvcB.getRecentCommands('CHITTI_001'); // caches [cmd1] on B
  await instanceA.upsertSettings('CHITTI_001', () => ({ a: 1, shared: 'fromA' }));
  await instanceB.getSettings('CHITTI_001'); // caches settings on B
  await instanceA.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: '2026-12-17T00:00:00.000Z',
    lastSeenAt: '2026-12-17T00:00:01.000Z',
    lastSeenMs: 2000001,
    heartbeatCount: 1,
    status: { emotion: 'NEUTRAL', sleeping: false }
  }));
  await instanceB.getDevice('CHITTI_001'); // caches heartbeatCount 1 on B

  // Advance A ahead of B's stale cache
  const cmd2 = await cmdSvcA.createCommand({ deviceId: 'CHITTI_001', type: 'SLEEP', payload: {} });
  await instanceA.upsertSettings('CHITTI_001', (cur) => ({ ...cur, fromAOnly: true }));
  await instanceA.upsertDevice('CHITTI_001', (cur) => ({
    ...cur,
    lastSeenAt: '2026-12-17T00:00:20.000Z',
    lastSeenMs: 2020000,
    heartbeatCount: 10,
    status: { emotion: 'HAPPY', sleeping: false }
  }));

  // B mutates within its stale cache window -> must refresh remote state before mutating (no clobbering A)
  const cmd3 = await cmdSvcB.createCommand({ deviceId: 'CHITTI_001', type: 'PAGE', payload: { page: 'CLOCK' } });
  const allCmds = await instanceA.getDeviceCommands('CHITTI_001', { refresh: true });
  assert.equal(allCmds.length, 3);
  assert.ok(allCmds.some((c) => c.id === cmd2.id));
  assert.ok(allCmds.some((c) => c.id === cmd3.id));

  await instanceB.upsertSettings('CHITTI_001', (cur) => ({ ...cur, fromBOnly: true }));
  const mergedSettings = await instanceA.getSettings('CHITTI_001', { refresh: true });
  assert.equal(mergedSettings.fromAOnly, true);
  assert.equal(mergedSettings.fromBOnly, true);

  await instanceB.upsertDevice('CHITTI_001', (cur) => ({
    ...cur,
    lastSeenAt: '2026-12-17T00:00:25.000Z',
    lastSeenMs: 2025000,
    heartbeatCount: (cur?.heartbeatCount || 0) + 1,
    status: { ...(cur?.status || {}), emotion: 'LOVE' }
  }));
  const freshDev = await instanceA.getDevice('CHITTI_001', { refresh: true });
  assert.equal(freshDev.heartbeatCount, 11);

  // DB failure fallback: expired non-mutating read falls back to cached value + logs warning
  nowMs += 2000;
  stubClient.failNextSelect('chitti_devices');
  const fallbackDev = await instanceB.getDevice('CHITTI_001');
  assert.equal(fallbackDev.heartbeatCount, 11);
  assert.ok(warnings.some((w) => w.meta?.bucket === 'devices'));

  // Mutation pre-read failure must throw (never overwrite DB with stale cache)
  stubClient.failNextSelect('chitti_commands');
  await assert.rejects(() => cmdSvcB.createCommand({
    deviceId: 'CHITTI_001',
    type: 'WAKE',
    payload: {}
  }), /Simulated transient SELECT failure/);

  // Cold-cache read failure (no cached fallback) must throw
  const coldInstance = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stubClient
  });
  stubClient.failNextSelect('chitti_devices');
  await assert.rejects(() => coldInstance.getDevice('CHITTI_001'), /Simulated transient SELECT failure/);
});
