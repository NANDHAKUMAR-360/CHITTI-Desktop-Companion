const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { createScheduleService, getZonedParts } = require('../src/services/scheduleService');
const { buildCompanionContext } = require('../src/services/companionContext');

const TEST_DEVICE_TOKEN = 'phase4-cal-device-token-1234';
const TEST_PASSCODE = 'phase4-cal-passcode-1234';

function createSupabaseCalendarStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };

  return {
    tables,
    from(tableName) {
      const store = tables[tableName];
      if (!store) throw new Error(`Unknown table ${tableName}`);
      return {
        select() {
          const filters = [];
          let orderCol = null;
          let asc = true;
          let lim = null;
          const execute = () => {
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
              const res = execute();
              return { data: res.data[0] || null, error: null };
            },
            then(resolve) { resolve(execute()); }
          };
          return chain;
        },
        async insert(records) {
          const list = Array.isArray(records) ? records : [records];
          for (const r of list) store.set(r.id, structuredClone(r));
          return { error: null };
        },
        async upsert(records) {
          const list = Array.isArray(records) ? records : [records];
          const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings')
            ? 'device_id'
            : 'id';
          for (const r of list) store.set(r[pk], structuredClone(r));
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
  };
}

async function startPhase4Server() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p4-'));
  const file = path.join(dir, 'store.json');
  const appCtx = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile: file
  });
  await appCtx.storage.init();
  const server = await new Promise((resolve) => {
    const s = appCtx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  async function req(method, route, { body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json() };
  }
  const login = await req('POST', '/api/auth/login', { body: { passcode: TEST_PASSCODE } });
  assert.equal(login.status, 200);
  return {
    ...appCtx,
    dashHeaders: { Authorization: `Bearer ${login.data.token}` },
    req,
    async close() {
      appCtx.scheduleService.stopScheduler();
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    }
  };
}

test('Phase 4: Deleting a linked reminder clears parent event linkedReminderId & reminderEnabled instead of leaving an orphan link', async () => {
  const ctx = await startPhase4Server();
  try {
    // Unauthenticated access must stay blocked
    const unauth = await ctx.req('GET', '/api/calendar/events');
    assert.equal(unauth.status, 401);

    const evRes = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: 'Doctor Appointment',
        type: 'PERSONAL',
        date: '2026-12-22',
        time: '11:00',
        reminderEnabled: true,
        reminderMinutesBefore: 15
      }
    });
    assert.equal(evRes.status, 201);
    const eventId = evRes.data.event.id;
    const reminderId = evRes.data.event.linkedReminderId;
    assert.ok(reminderId);

    // Directly delete the reminder via DELETE /api/calendar/reminders/:id
    const delRem = await ctx.req('DELETE', `/api/calendar/reminders/${reminderId}`, {
      headers: ctx.dashHeaders
    });
    assert.equal(delRem.status, 200);

    // Parent event must now have linkedReminderId=null and reminderEnabled=false
    const eventsAfter = await ctx.req('GET', '/api/calendar/events', { headers: ctx.dashHeaders });
    const evAfter = eventsAfter.data.events.find((e) => e.id === eventId);
    assert.equal(evAfter.linkedReminderId, null);
    assert.equal(evAfter.reminderEnabled, false);
    assert.equal(evAfter.syncStatus, 'DEVICE_OFFLINE');

    // Editing only title later must NOT silently resurrect the deleted reminder
    const edited = await ctx.req('PUT', `/api/calendar/events/${eventId}`, {
      headers: ctx.dashHeaders,
      body: { title: 'Updated Appointment Title' }
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.event.linkedReminderId, null);

    const remindersAfter = await ctx.req('GET', '/api/calendar/reminders', { headers: ctx.dashHeaders });
    assert.equal(remindersAfter.data.reminders.length, 0);
  } finally {
    await ctx.close();
  }
});

test('Phase 4: Rescheduling a fired ONE_TIME reminder schedules nextRunAt for the new slot without re-firing the same slot', async () => {
  const ctx = await startPhase4Server();
  try {
    const nowMs = Date.now();
    const nowParts = getZonedParts(new Date(nowMs), 'Asia/Kolkata');

    const created = await ctx.req('POST', '/api/calendar/reminders', {
      headers: ctx.dashHeaders,
      body: {
        title: 'Take Medicine',
        message: 'Evening dose reminder',
        type: 'ONE_TIME',
        startDate: nowParts.dateStr,
        startTime: nowParts.timeStr,
        enabled: true,
        timezone: 'Asia/Kolkata'
      }
    });
    assert.equal(created.status, 201);
    const remId = created.data.reminder.id;

    // Fire once
    const tick1 = await ctx.scheduleService.runSchedulerTick(nowMs + 1000);
    assert.equal(tick1.triggered.length, 1);

    // Toggling enabled=true WITHOUT changing the already-fired slot must keep nextRunAt=null (no duplicate)
    const reEnableSame = await ctx.req('PUT', `/api/calendar/reminders/${remId}`, {
      headers: ctx.dashHeaders,
      body: { enabled: true }
    });
    assert.equal(reEnableSame.status, 200);
    assert.equal(reEnableSame.data.reminder.nextRunAt, null);

    // Rescheduling to a future slot (+2 hours) must compute a valid future nextRunAt while preserving triggerCount
    const futureParts = getZonedParts(new Date(nowMs + 2 * 3600000), 'Asia/Kolkata');
    const rescheduled = await ctx.req('PUT', `/api/calendar/reminders/${remId}`, {
      headers: ctx.dashHeaders,
      body: {
        startDate: futureParts.dateStr,
        startTime: futureParts.timeStr,
        enabled: true
      }
    });
    assert.equal(rescheduled.status, 200);
    assert.ok(rescheduled.data.reminder.nextRunAt, 'Rescheduled ONE_TIME reminder should have nextRunAt populated');
    assert.equal(rescheduled.data.reminder.triggerCount, 1);

    // Must not fire before the new due minute, then must fire once at the new due minute
    const dueMs = Date.parse(rescheduled.data.reminder.nextRunAt);
    const tickEarly = await ctx.scheduleService.runSchedulerTick(dueMs - 1000);
    assert.equal(tickEarly.triggered.length, 0);

    const tickDue = await ctx.scheduleService.runSchedulerTick(dueMs + 1000);
    assert.equal(tickDue.triggered.length, 1);

    const after = await ctx.req('GET', '/api/calendar/reminders', { headers: ctx.dashHeaders });
    const finalRem = after.data.reminders.find((r) => r.id === remId);
    assert.equal(finalRem.triggerCount, 2);
    assert.equal(finalRem.enabled, false);
  } finally {
    await ctx.close();
  }
});

test('Phase 4: updateEvent propagates real reminder errors without orphaning and rolls back newly created reminders if event save fails', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p4-upd-'));
  const file = path.join(dir, 'store.json');
  const { JsonStorageService } = require('../src/services/storageService');
  const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new JsonStorageService(file, silentLogger);
  await storage.init();

  const svc = createScheduleService({
    storage,
    commandService: { async getCommandById() { return null; } },
    deviceService: { async getDeviceStatus() { return { online: false }; } },
    config: { defaultTimezone: 'Asia/Kolkata' },
    logger: silentLogger
  });

  try {
    // 1. Create event WITHOUT reminder, then simulate mutateEvents failure when enabling reminder on updateEvent
    const ev = await svc.createEvent({
      deviceId: 'CHITTI_001',
      title: 'Team Sync',
      type: 'PERSONAL',
      date: '2026-12-23',
      time: '10:00',
      repeat: 'NONE',
      reminderEnabled: false,
      reminderMinutesBefore: 0
    });

    const origMutateEvents = storage.mutateEvents.bind(storage);
    storage.mutateEvents = async () => {
      throw new Error('Injected event save timeout');
    };

    await assert.rejects(
      () => svc.updateEvent('CHITTI_001', ev.id, { reminderEnabled: true }),
      /Injected event save timeout/
    );

    // Newly created reminder must be rolled back (zero orphans left in storage)
    const remsAfter = await storage.getReminders('CHITTI_001');
    assert.equal(remsAfter.length, 0);

    // 2. Restore mutateEvents, enable reminder, then simulate DB error on mutateReminders during updateEvent
    storage.mutateEvents = origMutateEvents;
    const enabledEv = await svc.updateEvent('CHITTI_001', ev.id, { reminderEnabled: true });
    assert.ok(enabledEv.linkedReminderId);

    const origMutateReminders = storage.mutateReminders.bind(storage);
    storage.mutateReminders = async () => {
      throw new Error('Transient reminder DB error');
    };

    await assert.rejects(
      () => svc.updateEvent('CHITTI_001', ev.id, { title: 'Should Not Orphan' }),
      /Transient reminder DB error/
    );

    storage.mutateReminders = origMutateReminders;
    const remsStillOne = await storage.getReminders('CHITTI_001');
    assert.equal(remsStillOne.length, 1);
    assert.equal(remsStillOne[0].id, enabledEv.linkedReminderId);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Phase 4: runSchedulerTick isolates per-reminder command/log failures and restores unsent reminder state cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p4-sched-'));
  const file = path.join(dir, 'store.json');
  const { JsonStorageService } = require('../src/services/storageService');
  const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new JsonStorageService(file, silentLogger);
  await storage.init();

  const nowMs = Date.now();
  const nowParts = getZonedParts(new Date(nowMs), 'Asia/Kolkata');

  let failFirstCommand = true;
  let queuedCommands = [];
  const fakeCommandService = {
    async createCommand({ deviceId, type, payload }) {
      if (failFirstCommand) {
        failFirstCommand = false;
        throw new Error('Injected transient chitti_commands failure');
      }
      const cmd = { id: `cmd-${queuedCommands.length + 1}`, deviceId, type, payload, status: 'PENDING' };
      queuedCommands.push(cmd);
      return cmd;
    },
    async getCommandById(_d, id) {
      return queuedCommands.find((c) => c.id === id) || null;
    }
  };

  const svc = createScheduleService({
    storage,
    commandService: fakeCommandService,
    deviceService: { async getDeviceStatus() { return { online: false }; } },
    config: { defaultTimezone: 'Asia/Kolkata' },
    logger: silentLogger
  });

  try {
    const r1 = await svc.createReminder({
      deviceId: 'CHITTI_001',
      title: '   First Due Reminder   ',
      message: 'First message body',
      type: 'ONE_TIME',
      startDate: nowParts.dateStr,
      startTime: nowParts.timeStr,
      enabled: true,
      timezone: 'Asia/Kolkata'
    });
    const r2 = await svc.createReminder({
      deviceId: 'CHITTI_001',
      title: 'Second Due Reminder',
      message: 'Second message body',
      type: 'ONE_TIME',
      startDate: nowParts.dateStr,
      startTime: nowParts.timeStr,
      enabled: true,
      timezone: 'Asia/Kolkata'
    });

    // Simulate appendReminderLog failing too -> must NOT block command or mark second reminder unsent
    const origAppendLog = storage.appendReminderLog.bind(storage);
    storage.appendReminderLog = async () => {
      throw new Error('Log table transient error');
    };

    // Tick 1: r1 command fails (rolled back!), r2 command succeeds despite log error
    const tick1 = await svc.runSchedulerTick(nowMs + 1000);
    assert.equal(tick1.triggered.length, 1);
    assert.equal(tick1.triggered[0].reminderId, r2.id);
    assert.equal(queuedCommands.length, 1);

    const remsAfterTick1 = await storage.getReminders('CHITTI_001');
    const r1After1 = remsAfterTick1.find((r) => r.id === r1.id);
    const r2After1 = remsAfterTick1.find((r) => r.id === r2.id);
    assert.equal(r1After1.triggerCount, 0, 'r1 must stay retryable after command failure rollback');
    assert.equal(r1After1.enabled, true);
    assert.equal(r1After1.lastSlotKey, null);
    assert.equal(r2After1.triggerCount, 1);
    assert.equal(r2After1.lastCommandId, 'cmd-1');

    // Restore log writer; Tick 2 executes r1 cleanly without duplicating r2
    storage.appendReminderLog = origAppendLog;
    const tick2 = await svc.runSchedulerTick(nowMs + 5000);
    assert.equal(tick2.triggered.length, 1);
    assert.equal(tick2.triggered[0].reminderId, r1.id);
    assert.equal(queuedCommands.length, 2);

    const snap = await svc.getScheduleSnapshot('CHITTI_001');
    assert.equal(snap.reminderLogs.length, 1);
    assert.equal(snap.reminderLogs[0].reminderId, r1.id);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Phase 4: Companion context & proactive check-ins respect WEEKLY recurrence and start-date bounds + listEvents year+month filter', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p4-rec-'));
  const file = path.join(dir, 'store.json');
  const { JsonStorageService } = require('../src/services/storageService');
  const { createProactiveService } = require('../src/services/proactiveService');
  const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new JsonStorageService(file, silentLogger);
  await storage.init();

  const svc = createScheduleService({
    storage,
    commandService: { async getCommandById() { return null; } },
    deviceService: { async getDeviceStatus() { return { registered: false, online: false }; } },
    config: { defaultTimezone: 'Asia/Kolkata' },
    logger: silentLogger
  });
  const proactive = createProactiveService({
    storage,
    deviceService: { async getDeviceStatus() { return { registered: false, online: false }; } },
    scheduleService: svc,
    config: { defaultTimezone: 'Asia/Kolkata' },
    logger: silentLogger
  });

  try {
    // Weekly Sunday event starting 2026-12-13 (should match Sunday 2026-12-20, not Monday 2026-12-21)
    await svc.createEvent({
      deviceId: 'CHITTI_001',
      title: 'Weekly Review',
      type: 'PERSONAL',
      date: '2026-12-13',
      time: '10:00',
      repeat: 'WEEKLY',
      reminderEnabled: false,
      reminderMinutesBefore: 0
    });
    // Future DAILY event starting 2027-01-10 (must NOT appear on 2026-12-20 or in ?year=2026&month=12)
    await svc.createEvent({
      deviceId: 'CHITTI_001',
      title: 'Future Daily Habit',
      type: 'PERSONAL',
      date: '2027-01-10',
      time: '07:00',
      repeat: 'DAILY',
      reminderEnabled: false,
      reminderMinutesBefore: 0
    });
    // Future-month 2026 DAILY event starting 2026-12-25 (must NOT appear in ?year=2026&month=06)
    await svc.createEvent({
      deviceId: 'CHITTI_001',
      title: 'Late Dec Habit',
      type: 'PERSONAL',
      date: '2026-12-25',
      time: '08:00',
      repeat: 'DAILY',
      reminderEnabled: false,
      reminderMinutesBefore: 0
    });

    const june2026 = await svc.listEvents('CHITTI_001', { year: '2026', month: '06' });
    assert.equal(june2026.length, 0);

    // Sunday 2026-12-20 15:00 IST -> Weekly Review matches Today, NOT Future Daily Habit or Late Dec Habit
    const sunCtx = await buildCompanionContext({
      deviceId: 'CHITTI_001',
      deviceService: { async getDeviceStatus() { return { registered: false, online: false }; } },
      scheduleService: svc,
      config: { defaultTimezone: 'Asia/Kolkata' },
      now: new Date('2026-12-20T09:30:00Z')
    });
    assert.equal(sunCtx.summary.todayEventCount, 1);
    assert.match(sunCtx.contextBlock, /Today Calendar Events: 10:00 Weekly Review/);
    assert.doesNotMatch(sunCtx.contextBlock, /Future Daily Habit/);
    assert.doesNotMatch(sunCtx.contextBlock, /Late Dec Habit/);
    assert.equal(sunCtx.summary.tomorrowEventCount, 0);

    // Proactive check-in triggers for Weekly Review today (not Future Daily Habit) even while ESP32 is offline
    await proactive.updatePreferences('CHITTI_001', {
      enabled: true,
      greetingsEnabled: false,
      contextCheckInsEnabled: true,
      inactivityCheckInsEnabled: false,
      quietHours: { enabled: false, startHour: 22, endHour: 7 }
    });
    const check = await proactive.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      nowMs: Date.parse('2026-12-20T09:30:00Z'),
      preferredLanguage: 'ENGLISH',
      clientActive: true
    });
    assert.equal(check.triggered, true);
    assert.equal(check.message.kind, 'CONTEXT_EVENT');
    assert.match(check.message.text, /Weekly Review/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Phase 4: SupabaseStorageService.appendReminderLog on cold cache does not truncate historical logs on subsequent getSchedules', async () => {
  const stub = createSupabaseCalendarStub();
  const existingLogId = '00000000-0000-4000-8000-000000000099';
  stub.tables.chitti_reminder_logs.set(existingLogId, {
    id: existingLogId,
    device_id: 'CHITTI_001',
    reminder_id: null,
    title: 'Earlier Log',
    command_id: null,
    slot_key: '2026-12-20T08:00',
    triggered_at: '2026-12-20T02:30:00.000Z'
  });

  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger: { info() {}, warn() {}, error() {} },
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 }
  });
  await storage.init();

  // Cold cache appendReminderLog must NOT mark reminderLogs cache fresh with only 1 entry
  const newLogId = '00000000-0000-4000-8000-000000000100';
  await storage.appendReminderLog('CHITTI_001', {
    id: newLogId,
    reminderId: null,
    title: 'Newer Log',
    commandId: null,
    slotKey: '2026-12-20T09:00',
    triggeredAt: '2026-12-20T03:30:00.000Z'
  });

  const snap = await storage.getSchedules('CHITTI_001');
  assert.equal(snap.reminderLogs.length, 2);
});
