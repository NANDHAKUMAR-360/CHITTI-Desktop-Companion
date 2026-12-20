const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { JsonStorageService } = require('../src/services/storageService');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { createCommandService } = require('../src/services/commandService');
const { createDeviceService } = require('../src/services/deviceService');
const { createScheduleService } = require('../src/services/scheduleService');
const { createReminderQueueService } = require('../src/services/reminderQueueService');

function createSupabaseTestClient() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map(),
    chitti_hydration_state: new Map()
  };

  function from(tableName) {
    const store = tables[tableName];
    if (!store) throw new Error(`Unknown table: ${tableName}`);
    return {
      select() {
        const filters = [];
        let orderCol = null;
        let asc = true;
        let lim = null;
        const exec = () => {
          let rows = [...store.values()];
          for (const [col, val] of filters) rows = rows.filter((r) => r[col] === val);
          if (orderCol) {
            rows.sort((a, b) => (a[orderCol] === b[orderCol] ? 0 : (asc ? (a[orderCol] < b[orderCol] ? -1 : 1) : (a[orderCol] > b[orderCol] ? -1 : 1))));
          }
          if (lim !== null) rows = rows.slice(0, lim);
          return { data: rows.map((r) => structuredClone(r)), error: null };
        };
        const chain = {
          eq(c, v) { filters.push([c, v]); return chain; },
          neq(c, v) { filters.push([c, v]); return chain; },
          in() { return chain; },
          order(c, opts = {}) { orderCol = c; asc = opts.ascending !== false; return chain; },
          limit(n) { lim = n; return chain; },
          async maybeSingle() {
            const res = exec();
            return { data: res.data[0] || null, error: null };
          },
          then(resolve) {
            resolve(exec());
          }
        };
        return chain;
      },
      async upsert(records, opts = {}) {
        const list = Array.isArray(records) ? records : [records];
        const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings' || tableName === 'chitti_hydration_state')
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
      update(patch) {
        const eqFilters = [];
        const neqFilters = [];
        const inFilters = [];
        const execUpdate = () => {
          for (const [k, row] of [...store.entries()]) {
            const okEq = eqFilters.every(([c, v]) => row[c] === v);
            const okNeq = neqFilters.every(([c, v]) => row[c] !== v);
            const okIn = inFilters.every(([c, vals]) => vals.includes(row[c]));
            if (okEq && okNeq && okIn) {
              store.set(k, structuredClone({ ...row, ...patch }));
            }
          }
          return { error: null };
        };
        const chain = {
          eq(c, v) { eqFilters.push([c, v]); return chain; },
          neq(c, v) { neqFilters.push([c, v]); return chain; },
          in(c, vals) { inFilters.push([c, vals]); return chain; },
          then(resolve) {
            resolve(execUpdate());
          }
        };
        return chain;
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

  return { from, tables };
}

test('Stage 7.2 SQL 005 preserves additive schema, CHECK constraints, RLS deny-public, and service_role grants', async () => {
  const sql = await fs.readFile(
    path.resolve(__dirname, '../supabase/migrations/005_persistent_smart_reminders.sql'),
    'utf8'
  );

  assert.match(sql, /ALTER TABLE public\.chitti_reminders/);
  for (const col of [
    'persistent_until_touch',
    'priority',
    'display_state',
    'displayed_at',
    'dismissed_at',
    'dismiss_source',
    'last_dismissed_slot',
    'snooze_until',
    'reminder_category',
    'dedupe_key'
  ]) {
    assert.ok(sql.includes(col), `Missing expected column ${col} in 005 migration`);
  }

  for (const st of ['IDLE', 'QUEUED', 'DISPLAYED', 'DISMISSED', 'SNOOZED', 'EXPIRED']) {
    assert.ok(sql.includes(`'${st}'`), `Missing display_state CHECK value ${st}`);
  }
  for (const src of ['TOUCH', 'DASHBOARD', 'AUTO_EXPIRED']) {
    assert.ok(sql.includes(`'${src}'`), `Missing dismiss_source CHECK value ${src}`);
  }

  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.chitti_hydration_state/);
  assert.match(sql, /ALTER TABLE public\.chitti_hydration_state ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /CREATE POLICY "deny_public_hydration_state" ON public\.chitti_hydration_state\s+FOR ALL TO anon, authenticated USING \(false\) WITH CHECK \(false\)/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE\s+ON TABLE public\.chitti_hydration_state\s+TO service_role/);
  assert.doesNotMatch(sql, /DROP TABLE/i);
});

async function runAdapterParitySuite(makeAdapter, label) {
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const store = await makeAdapter(logger);
  await store.init();
  const deviceId = 'CHITTI_001';

  // 1. State & source validation
  const rLow = await store.createPersistentReminder(deviceId, {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Evening Walk',
    message: 'Take a 10 min break',
    type: 'DAILY',
    startDate: '2026-12-20',
    startTime: '17:00',
    priority: 1,
    displayState: 'QUEUED',
    reminderCategory: 'CUSTOM',
    persistentUntilTouch: true
  });
  const rHigh = await store.createPersistentReminder(deviceId, {
    id: '00000000-0000-4000-8000-000000000002',
    title: 'Mom Birthday',
    message: 'Call Mom!',
    type: 'YEARLY_BIRTHDAY',
    startDate: '2026-12-20',
    startTime: '09:00',
    nextRunAt: '2026-12-20T03:30:00.000Z',
    priority: 4,
    displayState: 'QUEUED',
    reminderCategory: 'BIRTHDAY',
    dedupeKey: 'birthday:2026-12-20:mom'
  });
  const rMedWater = await store.createPersistentReminder(deviceId, {
    id: '00000000-0000-4000-8000-000000000003',
    title: 'Drink Water',
    message: 'Hydrate 1 glass',
    type: 'HOURLY',
    startDate: '2026-12-20',
    startTime: '16:30',
    nextRunAt: '2026-12-20T11:00:00.000Z',
    priority: 3,
    displayState: 'QUEUED',
    reminderCategory: 'WATER',
    dedupeKey: 'water:2026-12-20T16:30'
  });
  assert.equal(rLow.displayState, 'QUEUED', `${label}: initial displayState`);

  await assert.rejects(() => store.createPersistentReminder(deviceId, {
    title: 'Bad State',
    message: 'Invalid',
    startDate: '2026-12-20',
    displayState: 'BOGUS'
  }), /displayState/i);

  // 2. Duplicate prevention (id & dedupeKey)
  await assert.rejects(() => store.createPersistentReminder(deviceId, {
    title: 'Mom Birthday Dup',
    message: 'Dup',
    startDate: '2026-12-20',
    dedupeKey: 'birthday:2026-12-20:mom'
  }), /already exists/i);

  const reused = await store.createPersistentReminder(deviceId, {
    title: 'Mom Birthday Dup',
    message: 'Dup',
    startDate: '2026-12-20',
    dedupeKey: 'birthday:2026-12-20:mom'
  }, { onDuplicate: 'return_existing' });
  assert.equal(reused.id, rHigh.id, `${label}: idempotent duplicate return`);

  // 3. Deterministic queue ordering: priority DESC (4 -> 3 -> 1)
  const queued = await store.getQueuedReminders(deviceId);
  assert.deepEqual(
    queued.map((r) => r.id),
    [rHigh.id, rMedWater.id, rLow.id],
    `${label}: queued reminders ordered by priority DESC`
  );

  // 4. Display state transitions + Touch & Dashboard dismissal recording + reminder log audit
  const shown = await store.updateReminderDisplayState(deviceId, rHigh.id, {
    displayState: 'DISPLAYED',
    displayedAt: '2026-12-20T12:00:00.000Z'
  });
  assert.equal(shown.displayState, 'DISPLAYED');
  assert.equal(shown.displayedAt, '2026-12-20T12:00:00.000Z');

  await assert.rejects(() => store.updateReminderDisplayState(deviceId, rHigh.id, {
    displayState: 'INVALID_STATE'
  }), /INVALID_DISPLAY_STATE|displayState/i);

  const activeSummary = await store.getActiveReminderState(deviceId);
  assert.equal(activeSummary.active?.id, rHigh.id);
  assert.equal(activeSummary.queued.length, 2);

  await store.appendReminderLog(deviceId, {
    id: '00000000-0000-4000-8000-000000000099',
    reminderId: rHigh.id,
    title: rHigh.title,
    commandId: null,
    slotKey: '2026-12-20T09:00',
    triggeredAt: '2026-12-20T03:30:00.000Z'
  });

  await assert.rejects(() => store.recordReminderDismissal(deviceId, rHigh.id, {
    dismissSource: 'VOICE'
  }), /dismissSource/i);

  const touchDismissed = await store.recordReminderDismissal(deviceId, rHigh.id, {
    dismissSource: 'TOUCH',
    dismissedAt: '2026-12-20T12:01:00.000Z',
    slotKey: '2026-12-20T09:00'
  });
  assert.equal(touchDismissed.displayState, 'DISMISSED');
  assert.equal(touchDismissed.dismissSource, 'TOUCH');
  assert.equal(touchDismissed.dismissedAt, '2026-12-20T12:01:00.000Z');
  assert.equal(touchDismissed.lastDismissedSlot, '2026-12-20T09:00');

  const dashDismissed = await store.recordReminderDismissal(deviceId, rLow.id, {
    dismissSource: 'DASHBOARD',
    dismissedAt: '2026-12-20T12:02:00.000Z',
    slotKey: '2026-12-20T17:00'
  });
  assert.equal(dashDismissed.displayState, 'DISMISSED');
  assert.equal(dashDismissed.dismissSource, 'DASHBOARD');

  const schedAfterDismiss = await store.getSchedules(deviceId, { refresh: true });
  const dismissedLog = schedAfterDismiss.reminderLogs.find((l) => l.reminderId === rHigh.id);
  assert.equal(dismissedLog.dismissSource, 'TOUCH');
  assert.equal(dismissedLog.dismissedAt, '2026-12-20T12:01:00.000Z');

  // 5. Hydration configuration validation + daily intake persistence + day rollover
  assert.equal(await store.getHydrationState(deviceId), null);

  await assert.rejects(() => store.saveHydrationConfig(deviceId, {
    waterGoal: 0
  }), /waterGoal/);
  await assert.rejects(() => store.saveHydrationConfig(deviceId, {
    waterIntervalMinutes: 5
  }), /waterIntervalMinutes/);
  await assert.rejects(() => store.saveHydrationConfig(deviceId, {
    waterStartHour: 20,
    waterEndHour: 10
  }), /waterEndHour/);

  const hydCfg = await store.saveHydrationConfig(deviceId, {
    waterGoal: 10,
    waterIntervalMinutes: 45,
    waterStartHour: 8,
    waterEndHour: 22,
    persistentUntilTouch: true
  });
  assert.equal(hydCfg.waterGoal, 10);
  assert.equal(hydCfg.waterIntervalMinutes, 45);
  assert.equal(hydCfg.waterCount, 0);

  // Concurrent daily water increments serialize cleanly
  await Promise.all([
    store.updateDailyWaterIntake(deviceId, { incrementBy: 1, waterDate: '2026-12-20' }),
    store.updateDailyWaterIntake(deviceId, { incrementBy: 1, waterDate: '2026-12-20' }),
    store.updateDailyWaterIntake(deviceId, { incrementBy: 1, waterDate: '2026-12-20' })
  ]);
  const intakeToday = await store.getHydrationState(deviceId, { refresh: true });
  assert.equal(intakeToday.waterCount, 3, `${label}: concurrent increments preserved`);
  assert.equal(intakeToday.waterDate, '2026-12-20');

  // Saving config later does NOT wipe today's intake count
  const cfgAfterIntake = await store.saveHydrationConfig(deviceId, { waterGoal: 12 });
  assert.equal(cfgAfterIntake.waterCount, 3);
  assert.equal(cfgAfterIntake.waterGoal, 12);

  // Next day automatically resets previous day's intake before incrementing
  const nextDayIntake = await store.updateDailyWaterIntake(deviceId, {
    incrementBy: 1,
    waterDate: '2026-12-21'
  });
  assert.equal(nextDayIntake.waterDate, '2026-12-21');
  assert.equal(nextDayIntake.waterCount, 1);

  // Verify expiresAt persistence round-trip
  const expTs = '2026-12-20T18:00:00.000Z';
  const rWithExpiry = await store.createPersistentReminder(deviceId, {
    id: '00000000-0000-4000-8000-000000000004',
    title: 'Short Notice',
    message: 'Check delivery',
    type: 'ONE_TIME',
    startDate: '2026-12-20',
    startTime: '17:30',
    expiresAt: expTs,
    priority: 2,
    displayState: 'QUEUED',
    reminderCategory: 'CUSTOM'
  });
  assert.equal(rWithExpiry.expiresAt, expTs, `${label}: expiresAt returned on create`);

  const queuedWithExp = await store.getQueuedReminders(deviceId, { refresh: true });
  const reloadedExp = queuedWithExp.find((r) => r.id === rWithExpiry.id);
  assert.equal(reloadedExp?.expiresAt, expTs, `${label}: expiresAt persisted across read`);

  // 6. Existing Calendar + Reminder CRUD regression protection
  const commandService = createCommandService({ storage: store, config: { maxCommandHistory: 100 }, logger });
  const deviceService = createDeviceService({
    storage: store,
    config: { offlineThresholdMs: 15000, pollingIntervalMs: 1200 },
    logger
  });
  const scheduleService = createScheduleService({
    storage: store,
    commandService,
    deviceService,
    config: { defaultDeviceId: deviceId, defaultTimezone: 'Asia/Kolkata', reminderCheckIntervalMs: 15000 },
    logger
  });

  const evt = await scheduleService.createEvent({
    deviceId,
    title: 'Project Demo',
    type: 'PERSONAL',
    date: '2026-12-22',
    time: '15:00',
    description: 'Regression check',
    personName: '',
    repeat: 'NONE',
    reminderEnabled: true,
    reminderMinutesBefore: 15
  });
  assert.ok(evt.linkedReminderId);
  const events = await scheduleService.listEvents(deviceId);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, 'Project Demo');
}

test('Stage 7.2: JsonStorageService persistent reminders, hydration state & calendar regression', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s72-json-'));
  const filePath = path.join(tmpDir, 'store.json');
  try {
    await runAdapterParitySuite((logger) => new JsonStorageService(filePath, logger), 'JsonStorageService');

    // Verify restart persistence from disk (including expiresAt and expiry sweep)
    const restarted = new JsonStorageService(filePath, { info() {}, warn() {}, error() {}, debug() {} });
    await restarted.init();
    const hydration = await restarted.getHydrationState('CHITTI_001');
    assert.equal(hydration.waterGoal, 12);
    assert.equal(hydration.waterCount, 1);
    assert.equal(hydration.waterDate, '2026-12-21');

    const queuedAfter = await restarted.getQueuedReminders('CHITTI_001');
    const expRem = queuedAfter.find((r) => r.id === '00000000-0000-4000-8000-000000000004');
    assert.equal(expRem?.expiresAt, '2026-12-20T18:00:00.000Z');
    const qSvc = createReminderQueueService({
      storage: restarted,
      config: { defaultDeviceId: 'CHITTI_001', defaultTimezone: 'Asia/Kolkata' },
      logger: { info() {}, warn() {}, error() {}, debug() {} }
    });
    const expOutcome = await qSvc.processDueSnoozesAndExpiries(Date.parse('2026-12-20T18:05:00.000Z'));
    assert.equal(expOutcome.expired.some((e) => e.reminderId === expRem.id), true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test('Stage 7.2: SupabaseStorageService persistent reminders, hydration state & restart persistence', async () => {
  const client = createSupabaseTestClient();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  await runAdapterParitySuite(
    (l) => new SupabaseStorageService({
      url: 'https://example.supabase.co',
      serviceRoleKey: 'stub-service-role-key',
      logger: l,
      client
    }),
    'SupabaseStorageService'
  );

  // Verify fresh SupabaseStorageService instance reads persisted Stage 7.2 + Migration 006 state
  const restarted = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    logger,
    client
  });
  await restarted.init();
  const hydration = await restarted.getHydrationState('CHITTI_001');
  assert.equal(hydration.waterGoal, 12);
  assert.equal(hydration.waterCount, 1);
  assert.equal(hydration.waterDate, '2026-12-21');

  const queued = await restarted.getQueuedReminders('CHITTI_001');
  assert.equal(queued.length, 2);
  const expRem = queued.find((r) => r.id === '00000000-0000-4000-8000-000000000004');
  assert.equal(expRem?.expiresAt, '2026-12-20T18:00:00.000Z');
  assert.equal(client.tables.chitti_reminders.get(expRem.id).expires_at, '2026-12-20T18:00:00.000Z');

  const qSvc = createReminderQueueService({
    storage: restarted,
    config: { defaultDeviceId: 'CHITTI_001', defaultTimezone: 'Asia/Kolkata' },
    logger
  });
  const expOutcome = await qSvc.processDueSnoozesAndExpiries(Date.parse('2026-12-20T18:05:00.000Z'));
  assert.equal(expOutcome.expired.some((e) => e.reminderId === expRem.id), true);

  // Verify Migration 006 additive columns
  const sql006 = await fs.readFile(
    path.resolve(__dirname, '../supabase/migrations/006_reminder_expires_at_and_water_ops.sql'),
    'utf8'
  );
  assert.match(sql006, /ALTER TABLE public\.chitti_reminders\s+ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL/i);
  assert.match(sql006, /ALTER TABLE public\.chitti_hydration_state\s+ADD COLUMN IF NOT EXISTS processed_op_ids JSONB NOT NULL DEFAULT/i);
});
