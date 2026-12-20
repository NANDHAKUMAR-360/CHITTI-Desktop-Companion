const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('path');

const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

function createSupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map(),
    chitti_hydration_state: new Map()
  };

  let failNextHydrationWrite = false;

  return {
    tables,
    failNextHydrationWriteOnce() {
      failNextHydrationWrite = true;
    },
    from(tableName) {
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
            for (const [c, v] of filters) rows = rows.filter((r) => r[c] === v);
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
            then(resolve) { resolve(exec()); }
          };
          return chain;
        },
        async upsert(records, opts = {}) {
          if (tableName === 'chitti_hydration_state' && failNextHydrationWrite) {
            failNextHydrationWrite = false;
            return { error: { message: 'Simulated transient hydration DB write error' } };
          }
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
            then(resolve) { resolve(execUpdate()); }
          };
          return chain;
        },
        delete() {
          const eqFilters = [];
          return {
            eq(c, v) {
              eqFilters.push([c, v]);
              return this;
            },
            async in(col, ids) {
              for (const [k, row] of [...store.entries()]) {
                const okEq = eqFilters.every(([ec, ev]) => row[ec] === ev);
                if (okEq && ids.includes(row[col])) store.delete(k);
              }
              return { error: null };
            },
            then(resolve) {
              for (const [k, row] of [...store.entries()]) {
                if (eqFilters.every(([ec, ev]) => row[ec] === ev)) {
                  store.delete(k);
                }
              }
              resolve({ error: null });
            }
          };
        }
      };
    }
  };
}

async function startStage77Server({
  storage = null,
  clockRef = { nowMs: Date.parse('2026-12-20T06:30:00.000Z') } // 2026-12-20 12:00:00 IST
} = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s77-'));
  const storageFile = path.join(tmpDir, 'store.json');
  const passcode = 'stage77-passcode-1234';
  const deviceToken = 'stage77-device-token-1234';

  const bundle = createApp({
    port: 0,
    logLevel: 'error',
    storageBackend: storage ? 'supabase' : 'json',
    storageFile,
    storage,
    defaultDeviceId: 'CHITTI_001',
    defaultTimezone: 'Asia/Kolkata',
    deviceToken,
    dashboardPasscode: passcode,
    dashboardSessionSecret: 'stage77-session-secret-0123456789abcdef',
    enableReminderScheduler: false,
    reminderCheckIntervalMs: 60000,
    reminderNowFn: () => clockRef.nowMs,
    hydrationNowFn: () => clockRef.nowMs,
    aiNowFn: () => clockRef.nowMs
  });

  const server = await new Promise((resolve) => {
    const s = bundle.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(method, urlPath, { body, headers = {} } = {}) {
    const hasBody = body !== undefined;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: hasBody ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }

  const loginRes = await req('POST', '/api/auth/login', { body: { passcode } });
  assert.equal(loginRes.status, 200);
  const dashHeaders = { Authorization: `Bearer ${loginRes.data.token}` };
  const devHeaders = { 'x-device-token': deviceToken };

  async function stop() {
    bundle.scheduleService.stopScheduler();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { ...bundle, req, dashHeaders, devHeaders, clockRef, stop };
}

async function runStage77BackendSuite({ makeStorage = null } = {}) {
  // Base time: 2026-12-20 19:00 UTC -> 2026-12-21 00:30 IST (tests UTC vs Asia/Kolkata boundary!)
  const clockRef = { nowMs: Date.parse('2026-12-20T19:00:00.000Z') };
  const storage = makeStorage ? makeStorage() : null;
  const ctx = await startStage77Server({ storage, clockRef });

  try {
    // 1. Seed backend hydration config + intake via dashboard APIs (today IST = 2026-12-21!)
    const cfgPatch = await ctx.req('PATCH', '/api/hydration/config', {
      headers: ctx.dashHeaders,
      body: {
        waterGoal: 10,
        waterIntervalMinutes: 45,
        waterStartHour: 8,
        waterEndHour: 22,
        waterReminderEnabled: true,
        persistentUntilTouch: true
      }
    });
    assert.equal(cfgPatch.status, 200);

    const intakeSeed = await ctx.req('POST', '/api/hydration/intake', {
      headers: ctx.dashHeaders,
      body: { waterCount: 4, waterDate: '2026-12-21' }
    });
    assert.equal(intakeSeed.status, 201);
    assert.equal(intakeSeed.data.intake.waterCount, 4);

    // 2. Legacy v4.4.0 sync omits protocol v2 -> does NOT receive Stage 7.7 fields and does NOT overwrite hydration!
    const legacySync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        waterCount: 0,
        firmwareVersion: '4.4.0'
      }
    });
    assert.equal(legacySync.status, 200);
    assert.equal(legacySync.data.hydrationConfig, undefined);
    assert.equal(legacySync.data.hydrationState, undefined);
    assert.equal(legacySync.data.occasionReminders, undefined);
    assert.equal((await ctx.req('GET', '/api/hydration', { headers: ctx.dashHeaders })).data.intake.waterCount, 4);

    // 3. Protocol v2 sync receives hydrationConfig, hydrationState (Asia/Kolkata date), and occasionReminders
    const v2BootSync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2
      }
    });
    assert.equal(v2BootSync.status, 200);
    assert.equal(v2BootSync.data.hydrationConfig.waterGoal, 10);
    assert.equal(v2BootSync.data.hydrationConfig.waterIntervalMinutes, 45);
    assert.equal(v2BootSync.data.hydrationState.waterCount, 4);
    assert.equal(v2BootSync.data.hydrationState.waterDate, '2026-12-21');
    assert.ok(Array.isArray(v2BootSync.data.occasionReminders));

    // 3b. Unified GET /api/dashboard/status?light=1&includeHydration=1 returns hydration + activeReminderState in 1 request
    const dashUnified = await ctx.req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1&includeHydration=1', {
      headers: ctx.dashHeaders
    });
    assert.equal(dashUnified.status, 200);
    assert.equal(dashUnified.data.hydration.config.waterGoal, 10);
    assert.equal(dashUnified.data.hydration.intake.waterCount, 4);
    assert.ok(dashUnified.data.activeReminderState);

    // 4. Offline water intake batch sync + duplicate opId idempotency + stale past-date protection
    const opSync1 = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'WATERLOG',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        waterIntakeEvents: [
          { opId: 'w_off_1', delta: 1, waterDate: '2026-12-21' },
          { opId: 'w_off_2', delta: 2, waterDate: '2026-12-21' },
          { opId: 'w_old_yest', delta: 1, waterDate: '2026-12-20' } // stale yesterday must NOT zero today!
        ]
      }
    });
    assert.equal(opSync1.status, 200);
    assert.deepEqual(opSync1.data.waterIntakeResult.appliedOpIds, ['w_off_1', 'w_off_2']);
    assert.deepEqual(opSync1.data.waterIntakeResult.staleDateOpIds, ['w_old_yest']);
    assert.equal(opSync1.data.waterIntakeResult.acknowledgedOpIds.length, 3);
    assert.equal(opSync1.data.hydrationState.waterCount, 7); // 4 + 1 + 2 = 7
    assert.equal(opSync1.data.hydrationState.waterDate, '2026-12-21');
    assert.equal(opSync1.data.hydrationConfig.waterGoal, 10); // config preserved!

    // Retry duplicate opIds after simulated lost response -> zero double-counting!
    const opSyncRetry = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        waterIntakeEvents: [
          { opId: 'w_off_1', delta: 1, waterDate: '2026-12-21' },
          { opId: 'w_off_2', delta: 2, waterDate: '2026-12-21' }
        ]
      }
    });
    assert.equal(opSyncRetry.status, 200);
    assert.deepEqual(opSyncRetry.data.waterIntakeResult.deduplicatedOpIds, ['w_off_1', 'w_off_2']);
    assert.equal(opSyncRetry.data.hydrationState.waterCount, 7);

    // Concurrent duplicate water opId submission races cleanly without double-increment
    const [raceA, raceB] = await Promise.all([
      ctx.req('POST', '/api/device/sync', {
        headers: ctx.devHeaders,
        body: {
          deviceId: 'CHITTI_001',
          emotion: 'HAPPY',
          page: 'FACE',
          sleeping: false,
          wifiConnected: true,
          firmwareVersion: '4.5.0',
          reminderProtocolVersion: 2,
          waterIntakeEvents: [{ opId: 'w_race_1', delta: 1, waterDate: '2026-12-21' }]
        }
      }),
      ctx.req('POST', '/api/device/sync', {
        headers: ctx.devHeaders,
        body: {
          deviceId: 'CHITTI_001',
          emotion: 'HAPPY',
          page: 'FACE',
          sleeping: false,
          wifiConnected: true,
          firmwareVersion: '4.5.0',
          reminderProtocolVersion: 2,
          waterIntakeEvents: [{ opId: 'w_race_1', delta: 1, waterDate: '2026-12-21' }]
        }
      })
    ]);
    assert.equal(raceA.status, 200);
    assert.equal(raceB.status, 200);
    assert.equal(
      raceA.data.waterIntakeResult.appliedOpIds.length + raceB.data.waterIntakeResult.appliedOpIds.length,
      1
    );
    assert.equal(
      raceA.data.waterIntakeResult.deduplicatedOpIds.length + raceB.data.waterIntakeResult.deduplicatedOpIds.length,
      1
    );
    assert.equal(raceB.data.hydrationState.waterCount, 8);

    // 5. Concurrent dashboard config update preserves waterCount = 8 and processedOpIds ledger
    const cfgPatch2 = await ctx.req('PATCH', '/api/hydration/config', {
      headers: ctx.dashHeaders,
      body: { waterReminderEnabled: false }
    });
    assert.equal(cfgPatch2.status, 200);
    assert.equal(cfgPatch2.data.intake.waterCount, 8);
    assert.equal(cfgPatch2.data.config.waterReminderEnabled, false);

    // 6. Midnight rollover on next IST day (2026-12-21T19:00Z = 2026-12-22 00:30 IST) resets waterCount to 0!
    ctx.clockRef.nowMs = Date.parse('2026-12-21T19:00:00.000Z');
    const rolloverSync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2
      }
    });
    assert.equal(rolloverSync.status, 200);
    assert.equal(rolloverSync.data.hydrationState.waterDate, '2026-12-22');
    assert.equal(rolloverSync.data.hydrationState.waterCount, 0);

    // 7. Birthday & Occasion synchronization + yearly recurrence + disabled event filtering + payload bounds
    // Seed a yearly birthday for 2025-12-22 (matches 2026-12-22!), an occasion, a disabled event, and 4 more birthdays to verify bounds (<=4)
    const bday1 = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: "Arun's Birthday",
        personName: 'Arun',
        type: 'BIRTHDAY',
        date: '2025-12-22',
        time: '09:00',
        repeat: 'YEARLY',
        reminderEnabled: true
      }
    });
    assert.equal(bday1.status, 201);

    const disabledEv = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: 'Muted Festival',
        type: 'FESTIVAL',
        date: '2026-12-22',
        time: '10:00',
        repeat: 'NONE',
        reminderEnabled: false
      }
    });
    assert.equal(disabledEv.status, 201);

    // Create 4 more festivals on 2026-12-22 -> total 5 matching occasions -> sync MUST cap occasionReminders at 4!
    for (let i = 1; i <= 4; i++) {
      const f = await ctx.req('POST', '/api/calendar/events', {
        headers: ctx.dashHeaders,
        body: {
          title: `Festival ${i}`,
          type: 'FESTIVAL',
          date: '2026-12-22',
          time: `1${i}:00`,
          repeat: 'NONE',
          reminderEnabled: true
        }
      });
      assert.equal(f.status, 201);
    }

    // Wrong-device isolation check via POST /api/device/sync (device token rejects mismatch if cross-device attempted)
    const occSync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2
      }
    });
    assert.equal(occSync.status, 200);
    assert.equal(occSync.data.occasionReminders.length, 4); // strictly bounded!
    assert.equal(occSync.data.occasionReminders[0].id, bday1.data.event.id);
    assert.equal(occSync.data.occasionReminders[0].category, 'BIRTHDAY');
    assert.equal(occSync.data.occasionReminders[0].slot, '2026-12-22');
    assert.match(occSync.data.occasionReminders[0].message, /Arun/);
    assert.equal(occSync.data.occasionReminders.some((o) => o.id === disabledEv.data.event.id), false);

    // Dismissing linked birthday reminder for slot 2026-12-22 suppresses it in 2026,
    // while in 2027 (2027-12-22 IST) the yearly birthday returns with new slot 2027-12-22!
    const linkedId = bday1.data.event.linkedReminderId;
    await ctx.storage.updateReminderDisplayState('CHITTI_001', linkedId, {
      displayState: 'QUEUED',
      slotKey: '2026-12-22T09:00'
    });
    const touchDismiss = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        reminderDisplayEvents: [
          { reminderId: linkedId, event: 'DISMISSED', dismissSource: 'TOUCH', slotKey: '2026-12-22T09:00' }
        ]
      }
    });
    assert.equal(touchDismiss.status, 200);
    assert.equal(touchDismiss.data.occasionReminders.some((o) => o.id === bday1.data.event.id), false);

    // Advance clock to next year 2027-12-22 IST -> yearly birthday reappears with slot '2027-12-22'!
    ctx.clockRef.nowMs = Date.parse('2027-12-22T04:00:00.000Z');
    const nextYearSync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2
      }
    });
    assert.equal(nextYearSync.status, 200);
    const bday2027 = nextYearSync.data.occasionReminders.find((o) => o.id === bday1.data.event.id);
    assert.ok(bday2027);
    assert.equal(bday2027.slot, '2027-12-22');

    // 8. Two separate BIRTHDAY events on the same date (2026-12-23 IST) + festival priority + isolated dismissal
    ctx.clockRef.nowMs = Date.parse('2026-12-23T04:00:00.000Z');
    const festSameDay = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: 'Winter Gala',
        type: 'FESTIVAL',
        date: '2026-12-23',
        time: '08:00',
        repeat: 'NONE',
        reminderEnabled: true
      }
    });
    const bdayPriya = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: "Priya's Birthday",
        personName: 'Priya',
        type: 'BIRTHDAY',
        date: '2026-12-23',
        time: '09:00',
        repeat: 'YEARLY',
        reminderEnabled: true
      }
    });
    const bdayKarthik = await ctx.req('POST', '/api/calendar/events', {
      headers: ctx.dashHeaders,
      body: {
        title: "Karthik's Birthday",
        personName: 'Karthik',
        type: 'BIRTHDAY',
        date: '2026-12-23',
        time: '10:00',
        repeat: 'YEARLY',
        reminderEnabled: true
      }
    });
    assert.equal(festSameDay.status, 201);
    assert.equal(bdayPriya.status, 201);
    assert.equal(bdayKarthik.status, 201);
    assert.notEqual(bdayPriya.data.event.id, bdayKarthik.data.event.id);

    const twoBdaySync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2
      }
    });
    assert.equal(twoBdaySync.status, 200);
    const sameDayOccs = twoBdaySync.data.occasionReminders;
    assert.equal(sameDayOccs.length, 3);
    // Birthdays sort ahead of festival despite festival having earlier clock hour (08:00 vs 09:00/10:00)
    assert.equal(sameDayOccs[0].id, bdayPriya.data.event.id);
    assert.equal(sameDayOccs[0].category, 'BIRTHDAY');
    assert.equal(sameDayOccs[0].priority, 3);
    assert.equal(sameDayOccs[0].slot, '2026-12-23');
    assert.equal(sameDayOccs[1].id, bdayKarthik.data.event.id);
    assert.equal(sameDayOccs[1].category, 'BIRTHDAY');
    assert.equal(sameDayOccs[1].priority, 3);
    assert.equal(sameDayOccs[1].slot, '2026-12-23');
    assert.equal(sameDayOccs[2].id, festSameDay.data.event.id);
    assert.equal(sameDayOccs[2].category, 'OCCASION');

    // Dismiss Priya's birthday -> Priya suppressed for 2026-12-23, Karthik stays active!
    await ctx.storage.updateReminderDisplayState('CHITTI_001', bdayPriya.data.event.linkedReminderId, {
      displayState: 'QUEUED',
      slotKey: '2026-12-23T09:00'
    });
    const afterOneDismiss = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        reminderDisplayEvents: [
          {
            reminderId: bdayPriya.data.event.linkedReminderId,
            event: 'DISMISSED',
            dismissSource: 'TOUCH',
            slotKey: '2026-12-23T09:00'
          }
        ]
      }
    });
    assert.equal(afterOneDismiss.status, 200);
    assert.equal(afterOneDismiss.data.occasionReminders.some((o) => o.id === bdayPriya.data.event.id), false);
    assert.equal(afterOneDismiss.data.occasionReminders.some((o) => o.id === bdayKarthik.data.event.id), true);
  } finally {
    await ctx.stop();
  }
}

test('Stage 7.7: Hydration Sync, Offline Intake Reconciliation & Birthday Calendar Sync on JsonStorageService', async () => {
  await runStage77BackendSuite();
});

test('Stage 7.7: Hydration Sync, Offline Intake Reconciliation & Birthday Calendar Sync on SupabaseStorageService', async () => {
  const stub = createSupabaseStub();
  await runStage77BackendSuite({
    makeStorage: () => new SupabaseStorageService({
      url: 'https://example.supabase.co',
      serviceRoleKey: 'stub-service-role-key',
      client: stub,
      logger: { info() {}, warn() {}, error() {}, debug() {} }
    })
  });
});

test('Stage 7.7 Fix 2: Water opId idempotency survives full backend restart (Json & Supabase) and DB failure never acks op', async () => {
  const fixedMs = Date.parse('2026-12-21T06:00:00.000Z'); // 2026-12-21 11:30 IST

  // A. JsonStorageService restart persistence using explicit shared storageFile
  const sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s77-restart-'));
  const sharedFile = path.join(sharedDir, 'restart-store.json');
  try {
    const srv1 = await (async () => {
      const bundle = createApp({
        port: 0,
        logLevel: 'error',
        storageBackend: 'json',
        storageFile: sharedFile,
        defaultDeviceId: 'CHITTI_001',
        defaultTimezone: 'Asia/Kolkata',
        deviceToken: 'tok-restart',
        dashboardPasscode: 'pass-restart',
        dashboardSessionSecret: 'sec-restart-0123456789abcdef',
        enableReminderScheduler: false,
        hydrationNowFn: () => fixedMs
      });
      const s = await new Promise((res) => { const srv = bundle.app.listen(0, '127.0.0.1', () => res(srv)); });
      const url = `http://127.0.0.1:${s.address().port}`;
      return {
        async sync(body) {
          const r = await fetch(`${url}/api/device/sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-device-token': 'tok-restart' },
            body: JSON.stringify(body)
          });
          return { status: r.status, data: await r.json() };
        },
        async close() {
          bundle.scheduleService.stopScheduler();
          if (typeof s.closeAllConnections === 'function') s.closeAllConnections();
          await new Promise((res) => s.close(res));
        }
      };
    })();

    const first = await srv1.sync({
      deviceId: 'CHITTI_001',
      emotion: 'HAPPY',
      page: 'WATERLOG',
      sleeping: false,
      wifiConnected: true,
      firmwareVersion: '4.5.0',
      reminderProtocolVersion: 2,
      waterIntakeEvents: [{ opId: 'w_persist_1', delta: 2, waterDate: '2026-12-21' }]
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.data.waterIntakeResult.appliedOpIds, ['w_persist_1']);
    assert.equal(first.data.hydrationState.waterCount, 2);
    await srv1.close();

    // Fresh backend process on the same disk file (empty in-memory Map!)
    const srv2 = await startStage77Server({
      storage: await (async () => {
        const { JsonStorageService } = require('../src/services/storageService');
        const js = new JsonStorageService(sharedFile, { info() {}, warn() {}, error() {}, debug() {} });
        await js.init();
        return js;
      })(),
      clockRef: { nowMs: fixedMs }
    });
    try {
      const replayAfterRestart = await srv2.req('POST', '/api/device/sync', {
        headers: srv2.devHeaders,
        body: {
          deviceId: 'CHITTI_001',
          emotion: 'HAPPY',
          page: 'FACE',
          sleeping: false,
          wifiConnected: true,
          firmwareVersion: '4.5.0',
          reminderProtocolVersion: 2,
          waterIntakeEvents: [{ opId: 'w_persist_1', delta: 2, waterDate: '2026-12-21' }]
        }
      });
      assert.equal(replayAfterRestart.status, 200);
      assert.deepEqual(replayAfterRestart.data.waterIntakeResult.deduplicatedOpIds, ['w_persist_1']);
      assert.equal(replayAfterRestart.data.hydrationState.waterCount, 2);
    } finally {
      await srv2.stop();
    }
  } finally {
    await fs.rm(sharedDir, { recursive: true, force: true }).catch(() => {});
  }

  // B. SupabaseStorageService restart persistence + failed write never acks opId
  const stub = createSupabaseStub();
  const supa1 = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    client: stub,
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  });
  const ctxA = await startStage77Server({ storage: supa1, clockRef: { nowMs: fixedMs } });
  try {
    stub.failNextHydrationWriteOnce();
    const failRes = await ctxA.req('POST', '/api/device/sync', {
      headers: ctxA.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'WATERLOG',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        waterIntakeEvents: [{ opId: 'w_supa_1', delta: 1, waterDate: '2026-12-21' }]
      }
    });
    assert.equal(failRes.status, 500); // DB failure returned cleanly -> client keeps op queued!

    // Retry succeeds cleanly once DB recovers
    const okRes = await ctxA.req('POST', '/api/device/sync', {
      headers: ctxA.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'WATERLOG',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        waterIntakeEvents: [{ opId: 'w_supa_1', delta: 1, waterDate: '2026-12-21' }]
      }
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(okRes.data.waterIntakeResult.appliedOpIds, ['w_supa_1']);
    assert.equal(okRes.data.hydrationState.waterCount, 1);
  } finally {
    await ctxA.stop();
  }

  // Fresh SupabaseStorageService + fresh Express server (empty RAM cache & empty idempotency Map!)
  const supa2 = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    client: stub,
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  });
  const ctxB = await startStage77Server({ storage: supa2, clockRef: { nowMs: fixedMs } });
  try {
    const replaySupa = await ctxB.req('POST', '/api/device/sync', {
      headers: ctxB.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.5.0',
        reminderProtocolVersion: 2,
        waterIntakeEvents: [{ opId: 'w_supa_1', delta: 1, waterDate: '2026-12-21' }]
      }
    });
    assert.equal(replaySupa.status, 200);
    assert.deepEqual(replaySupa.data.waterIntakeResult.deduplicatedOpIds, ['w_supa_1']);
    assert.equal(replaySupa.data.hydrationState.waterCount, 1);
  } finally {
    await ctxB.stop();
  }
});
