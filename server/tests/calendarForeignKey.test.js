const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

const TEST_DEVICE_TOKEN = 'calendar-fk-device-token-12345';
const TEST_PASSCODE = 'calendar-fk-passcode-1234';

/**
 * FK-enforcing Supabase stub reproducing PostgreSQL constraints from
 * 001_initial_schema.sql, specifically:
 *   chitti_reminders.source_event_id -> chitti_calendar_events(id) ON DELETE SET NULL
 * plus ordered operation logs and fault-injection hooks for rollback verification.
 */
function createFkEnforcingSupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };

  const operationLog = [];
  const faults = {
    failReminderUpsertCount: 0,
    failEventUpsertAtCall: 0,
    failEventRollbackOnce: false
  };
  let eventUpsertCalls = 0;

  return {
    tables,
    operationLog,
    faults,
    resetLogs() {
      operationLog.length = 0;
      eventUpsertCalls = 0;
    },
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
            then(resolve) {
              resolve(execute());
            }
          };
          return chain;
        },
        async insert(records) {
          operationLog.push(`insert:${tableName}`);
          const list = Array.isArray(records) ? records : [records];
          for (const r of list) store.set(r.id, structuredClone(r));
          return { error: null };
        },
        async upsert(records) {
          const list = Array.isArray(records) ? records : [records];
          operationLog.push(`upsert:${tableName}`);

          if (tableName === 'chitti_calendar_events') {
            eventUpsertCalls += 1;
            if (faults.failEventUpsertAtCall > 0 && eventUpsertCalls === faults.failEventUpsertAtCall) {
              faults.failEventUpsertAtCall = 0;
              return { error: { message: 'Injected event link upsert failure' } };
            }
          }

          if (tableName === 'chitti_reminders') {
            if (faults.failReminderUpsertCount > 0) {
              faults.failReminderUpsertCount -= 1;
              return { error: { message: 'Injected reminder upsert failure' } };
            }
            for (const r of list) {
              if (r.source_event_id && !tables.chitti_calendar_events.has(r.source_event_id)) {
                return {
                  error: {
                    message:
                      'insert or update on table "chitti_reminders" violates foreign key constraint "chitti_reminders_source_event_id_fkey"'
                  }
                };
              }
            }
          }

          const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings')
            ? 'device_id'
            : 'id';
          for (const r of list) store.set(r[pk], structuredClone(r));
          return { error: null };
        },
        delete() {
          return {
            async in(col, ids) {
              operationLog.push(`delete:${tableName}`);
              if (tableName === 'chitti_calendar_events' && faults.failEventRollbackOnce) {
                faults.failEventRollbackOnce = false;
                return { error: { message: 'Injected rollback delete failure' } };
              }
              for (const [key, row] of [...store.entries()]) {
                if (ids.includes(row[col])) {
                  store.delete(key);
                  // Simulate ON DELETE SET NULL for chitti_reminders.source_event_id
                  if (tableName === 'chitti_calendar_events' && col === 'id') {
                    for (const [remKey, remRow] of tables.chitti_reminders.entries()) {
                      if (remRow.source_event_id === row.id) {
                        tables.chitti_reminders.set(remKey, { ...remRow, source_event_id: null });
                      }
                    }
                  }
                }
              }
              return { error: null };
            }
          };
        }
      };
    }
  };
}

async function startTestServer(stub, warnings = []) {
  const logger = {
    info() {},
    warn(msg, meta) { warnings.push({ msg, meta }); },
    error() {},
    debug() {}
  };
  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 0, settingsMs: 5000 }
  });
  await storage.init();

  const { app } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storage,
    logger
  });

  // Override internal logger on scheduleService? `createApp` creates its own logger unless we inspect app/use unit helper.
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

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
    server,
    storage,
    dashHeaders: { Authorization: `Bearer ${login.data.token}` },
    req,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test('Calendar FK 1 & 2: POST /api/calendar/events persists parent event before reminder and satisfies source_event_id FK', async () => {
  const stub = createFkEnforcingSupabaseStub();

  // Verify the FK-enforcing stub itself rejects orphaned source_event_id
  const orphanCheck = await stub.from('chitti_reminders').upsert({
    id: '00000000-0000-4000-8000-000000000001',
    device_id: 'CHITTI_001',
    source_event_id: '00000000-0000-4000-8000-999999999999'
  });
  assert.match(orphanCheck.error.message, /chitti_reminders_source_event_id_fkey/);

  const ctx = await startTestServer(stub);
  try {
    stub.resetLogs();
    const res = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Project Demo Review',
        type: 'PERSONAL',
        date: '2026-12-21',
        time: '10:30',
        repeat: 'NONE',
        reminderEnabled: true,
        reminderMinutesBefore: 15
      }
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.ok, true);
    const createdEvent = res.data.event;
    assert.ok(createdEvent.id);
    assert.ok(createdEvent.linkedReminderId);

    // Verify exact write sequence: parent event persisted before reminder, then linkedReminderId updated
    assert.deepEqual(stub.operationLog, [
      'upsert:chitti_calendar_events',
      'upsert:chitti_reminders',
      'upsert:chitti_calendar_events'
    ]);

    const storedEvent = stub.tables.chitti_calendar_events.get(createdEvent.id);
    const storedReminder = stub.tables.chitti_reminders.get(createdEvent.linkedReminderId);
    assert.ok(storedEvent);
    assert.ok(storedReminder);
    assert.equal(storedEvent.linked_reminder_id, storedReminder.id);
    assert.equal(storedReminder.source_event_id, storedEvent.id);
  } finally {
    await ctx.close();
  }
});

test('Calendar FK 3: POST /api/calendar/events with reminderEnabled=false skips reminder creation cleanly', async () => {
  const stub = createFkEnforcingSupabaseStub();
  const ctx = await startTestServer(stub);
  try {
    stub.resetLogs();
    const res = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Static Calendar Note',
        type: 'SPECIAL_OCCASION',
        date: '2026-12-25',
        time: '09:00',
        repeat: 'YEARLY',
        reminderEnabled: false
      }
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.event.linkedReminderId, null);
    assert.deepEqual(stub.operationLog, ['upsert:chitti_calendar_events']);
    assert.equal(stub.tables.chitti_calendar_events.size, 1);
    assert.equal(stub.tables.chitti_reminders.size, 0);
  } finally {
    await ctx.close();
  }
});

test('Calendar FK 4: Compensating cleanup rolls back event and reminder on failure without touching unrelated records', async () => {
  const stub = createFkEnforcingSupabaseStub();
  const ctx = await startTestServer(stub);
  try {
    // Seed an unrelated event and unrelated reminder first
    const baselineEv = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Unrelated Existing Event',
        type: 'PERSONAL',
        date: '2026-12-22',
        time: '08:00',
        reminderEnabled: false
      }
    });
    assert.equal(baselineEv.status, 201);
    const baselineRem = await ctx.req('POST', '/api/calendar/reminders', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Unrelated Reminder',
        message: 'Drink water',
        type: 'ONE_TIME',
        startDate: '2026-12-22',
        startTime: '11:00'
      }
    });
    assert.equal(baselineRem.status, 201);

    // Scenario A: reminder insert fails -> newly created parent event is rolled back
    stub.resetLogs();
    stub.faults.failReminderUpsertCount = 1;
    const failA = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Should Roll Back Event',
        type: 'PERSONAL',
        date: '2026-12-23',
        time: '14:00',
        reminderEnabled: true
      }
    });
    assert.equal(failA.status, 500);
    assert.equal(failA.data.ok, false);
    assert.equal(stub.tables.chitti_calendar_events.size, 1);
    assert.ok(stub.tables.chitti_calendar_events.has(baselineEv.data.event.id));
    assert.equal(stub.tables.chitti_reminders.size, 1);
    assert.ok(stub.tables.chitti_reminders.has(baselineRem.data.reminder.id));

    // Scenario B: reminder succeeds, but linking linkedReminderId back onto event fails -> BOTH cleaned up
    stub.resetLogs();
    stub.faults.failEventUpsertAtCall = 2; // 1st is initial parent insert, 2nd is link update
    const failB = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Should Roll Back Both',
        type: 'BIRTHDAY',
        date: '2026-12-24',
        time: '16:00',
        reminderEnabled: true
      }
    });
    assert.equal(failB.status, 500);
    assert.equal(failB.data.ok, false);
    assert.equal(stub.tables.chitti_calendar_events.size, 1);
    assert.equal(stub.tables.chitti_reminders.size, 1);
    assert.ok(stub.tables.chitti_calendar_events.has(baselineEv.data.event.id));
    assert.ok(stub.tables.chitti_reminders.has(baselineRem.data.reminder.id));

    // Scenario C: link-upsert error preserves original error message at service level and rolls back both rows
    const warnings = [];
    const { createScheduleService } = require('../src/services/scheduleService');
    const warnSvc = createScheduleService({
      storage: ctx.storage,
      commandService: { async getCommandById() { return null; } },
      deviceService: { async getDeviceStatus() { return { online: true }; } },
      config: { defaultTimezone: 'Asia/Kolkata' },
      logger: { info() {}, warn(msg, meta) { warnings.push({ msg, meta }); }, error() {} }
    });
    stub.resetLogs();
    stub.faults.failEventUpsertAtCall = 2;
    await assert.rejects(
      () => warnSvc.createEvent({
        deviceId: 'CHITTI_001',
        title: 'Link Failure Preserves Original Error',
        type: 'PERSONAL',
        date: '2026-12-26',
        time: '13:00',
        reminderEnabled: true
      }),
      /Injected event link upsert failure/
    );
    assert.equal(stub.tables.chitti_calendar_events.size, 1);
    assert.equal(stub.tables.chitti_reminders.size, 1);

    // Scenario D: cleanup delete itself fails -> warning logged, original error preserved cleanly
    stub.faults.failReminderUpsertCount = 1;
    stub.faults.failEventRollbackOnce = true;
    await assert.rejects(
      () => warnSvc.createEvent({
        deviceId: 'CHITTI_001',
        title: 'Cleanup Failure Preserves Original Error',
        type: 'PERSONAL',
        date: '2026-12-26',
        time: '12:00',
        reminderEnabled: true
      }),
      /Injected reminder upsert failure/
    );
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].msg, /roll back calendar event/);
  } finally {
    await ctx.close();
  }
});

test('Calendar FK 5: updateEvent and deleteEvent preserve linked reminder FK integrity', async () => {
  const stub = createFkEnforcingSupabaseStub();
  const ctx = await startTestServer(stub);
  try {
    // Start with reminderEnabled=false, then enable reminder on updateEvent
    const created = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Initial Event',
        type: 'PERSONAL',
        date: '2026-12-27',
        time: '09:00',
        reminderEnabled: false
      }
    });
    assert.equal(created.status, 201);
    const eventId = created.data.event.id;

    const updated1 = await ctx.req('PUT', `/api/calendar/events/${eventId}?deviceId=CHITTI_001`, {
      headers: ctx.dashHeaders,
      body: {
        title: 'Initial Event Updated',
        reminderEnabled: true,
        reminderMinutesBefore: 10
      }
    });
    assert.equal(updated1.status, 200);
    const remId = updated1.data.event.linkedReminderId;
    assert.ok(remId);
    assert.equal(stub.tables.chitti_reminders.get(remId).source_event_id, eventId);

    // Update linked event again -> linked reminder stays intact
    const updated2 = await ctx.req('PUT', `/api/calendar/events/${eventId}?deviceId=CHITTI_001`, {
      headers: ctx.dashHeaders,
      body: { time: '10:00' }
    });
    assert.equal(updated2.status, 200);
    assert.equal(updated2.data.event.linkedReminderId, remId);
    assert.equal(stub.tables.chitti_reminders.get(remId).start_time, '09:50');

    // Delete event -> deletes parent event (ON DELETE SET NULL) and linked reminder cleanly
    const del = await ctx.req('DELETE', `/api/calendar/events/${eventId}?deviceId=CHITTI_001`, {
      headers: ctx.dashHeaders
    });
    assert.equal(del.status, 200);
    assert.equal(stub.tables.chitti_calendar_events.size, 0);
    assert.equal(stub.tables.chitti_reminders.size, 0);
  } finally {
    await ctx.close();
  }
});
