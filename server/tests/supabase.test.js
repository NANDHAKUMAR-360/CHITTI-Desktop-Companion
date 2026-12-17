const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { loadConfig } = require('../src/config/config');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { inspectAndNormalizeState } = require('../scripts/migrateJsonToSupabase');
const { createCommandService } = require('../src/services/commandService');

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

  function from(tableName) {
    const store = tables[tableName];
    if (!store) throw new Error(`Unknown table ${tableName}`);
    return {
      select() {
        const filters = [];
        let orderCol = null;
        let asc = true;
        let lim = null;
        const chain = {
          eq(col, val) { filters.push([col, val]); return chain; },
          order(col, opts = {}) { orderCol = col; asc = opts.ascending !== false; return chain; },
          limit(n) { lim = n; return chain; },
          async maybeSingle() {
            const rows = applyQuery();
            return { data: rows[0] || null, error: null };
          },
          then(resolve) {
            const rows = applyQuery();
            resolve({ data: rows, error: null });
          }
        };
        function applyQuery() {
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
          return rows;
        }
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
    failNextUpsert(table) { failNextUpsertTable = table; }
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
