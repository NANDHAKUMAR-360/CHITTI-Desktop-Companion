const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('path');

const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { getZonedParts } = require('../src/services/scheduleService');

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

  let failNextCommandInsert = false;

  return {
    tables,
    failNextCommandInsertOnce() {
      failNextCommandInsert = true;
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
          if (tableName === 'chitti_commands' && failNextCommandInsert) {
            failNextCommandInsert = false;
            return { error: { message: 'Simulated transient command insert failure' } };
          }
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
          return {
            async in(col, ids) {
              for (const [k, row] of [...store.entries()]) {
                if (ids.includes(row[col])) store.delete(k);
              }
              return { error: null };
            }
          };
        }
      };
    }
  };
}

async function startStage74Server({ storage = null, clockRef = { nowMs: Date.parse('2026-12-20T12:00:00.000Z') } } = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s74-'));
  const bundle = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: 'stage74-device-token',
    dashboardPasscode: 'stage74-passcode',
    dashboardSessionSecret: 'stage74-session-secret',
    storageBackend: storage ? 'supabase' : 'json',
    storageFile: path.join(tmpDir, 'store.json'),
    storage,
    reminderNowFn: () => clockRef.nowMs,
    hydrationNowFn: () => clockRef.nowMs,
    defaultDeviceId: 'CHITTI_001',
    defaultTimezone: 'Asia/Kolkata'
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
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }

  const login = await req('POST', '/api/auth/login', { body: { passcode: 'stage74-passcode' } });
  const dashHeaders = { Authorization: `Bearer ${login.data.token}` };
  const devHeaders = { 'x-device-token': 'stage74-device-token' };

  return {
    ...bundle,
    req,
    dashHeaders,
    devHeaders,
    clockRef,
    async close() {
      bundle.scheduleService.stopScheduler();
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  };
}

async function runStage74Suite({ makeStorage = null, clockRef, label }) {
  const storage = makeStorage ? makeStorage() : null;
  const ctx = await startStage74Server({ storage, clockRef });
  const deviceId = 'CHITTI_001';

  try {
    // 1. Auth & Device isolation
    assert.equal((await ctx.req('GET', '/api/reminders/queue')).status, 401);
    assert.equal((await ctx.req('POST', '/api/device/reminders/r1/dismiss', { body: {} })).status, 401);
    assert.equal((await ctx.req('GET', '/api/reminders/queue?deviceId=CHITTI_002', { headers: ctx.dashHeaders })).status, 403);
    assert.equal((await ctx.req('POST', '/api/device/reminders/r1/dismiss', {
      headers: ctx.devHeaders,
      body: { deviceId: 'CHITTI_002' }
    })).status, 403);

    // 2. Concurrent queue insertion, priority sorting, max capacity 8 & safe displacement
    const inserted = await Promise.all(
      [1, 2, 3, 4, 2, 3, 2, 2].map((prio, idx) =>
        ctx.reminderQueueService.createPersistentReminder(deviceId, {
          title: `Rem ${idx}`,
          message: `Message ${idx}`,
          type: 'ONE_TIME',
          startDate: '2026-12-20',
          startTime: `1${idx % 9}:00`,
          nextRunAt: `2026-12-20T0${idx}:00:00.000Z`,
          priority: prio,
          displayState: 'QUEUED',
          reminderCategory: idx === 0 ? 'CUSTOM' : 'WATER'
        })
      )
    );
    assert.equal(inserted.length, 8, `${label}: 8 active reminders admitted`);

    // Confirm highest-priority item becomes DISPLAYED
    const highPrio = inserted[3]; // priority 4
    await ctx.reminderQueueService.confirmDisplayed(deviceId, highPrio.id);
    const activeOverview = await ctx.req('GET', '/api/reminders/queue?refresh=1', { headers: ctx.dashHeaders });
    assert.equal(activeOverview.status, 200);
    assert.equal(activeOverview.data.used, 8);
    assert.equal(activeOverview.data.remaining, 0);
    assert.equal(activeOverview.data.active.id, highPrio.id);
    assert.equal(activeOverview.data.queued[0].priority >= activeOverview.data.queued[1].priority, true);

    // Inserting priority 1 when queue is full (lowest QUEUED is priority 1) fails with 409 REMINDER_QUEUE_FULL
    await assert.rejects(() => ctx.reminderQueueService.createPersistentReminder(deviceId, {
      title: 'Blocked Low',
      message: 'Should fail safely',
      startDate: '2026-12-20',
      priority: 1,
      displayState: 'QUEUED'
    }), /REMINDER_QUEUE_FULL|queue is full/i);

    // Inserting strictly higher priority 4 safely demotes priority 1 QUEUED reminder back to IDLE (never deleted, DISPLAYED preserved)
    const urgentBirthday = await ctx.reminderQueueService.createPersistentReminder(deviceId, {
      title: 'Urgent Birthday',
      message: 'Birthday today!',
      startDate: '2026-12-20',
      priority: 4,
      displayState: 'QUEUED',
      reminderCategory: 'BIRTHDAY',
      dedupeKey: 'bday:urgent:2026-12-20'
    });
    const allRemsAfterCap = await ctx.storage.getReminders(deviceId, { refresh: true });
    assert.equal(allRemsAfterCap.length, 9, `${label}: no silent deletion on capacity displacement`);
    assert.equal(allRemsAfterCap.find((r) => r.id === inserted[0].id).displayState, 'IDLE');
    assert.equal(allRemsAfterCap.find((r) => r.id === highPrio.id).displayState, 'DISPLAYED');

    // Duplicate dedupeKey rejected
    await assert.rejects(() => ctx.reminderQueueService.createPersistentReminder(deviceId, {
      title: 'Dup Birthday',
      message: 'Dup',
      startDate: '2026-12-20',
      dedupeKey: 'bday:urgent:2026-12-20'
    }), /already exists/i);

    // 3. Snooze & restore lifecycle + invalid/past snooze rejection + expiry distinct from dismissal
    assert.equal((await ctx.req('POST', `/api/reminders/${highPrio.id}/snooze`, {
      headers: ctx.dashHeaders,
      body: { snoozeMinutes: 0 }
    })).status, 400);

    assert.equal((await ctx.req('POST', `/api/reminders/${highPrio.id}/snooze`, {
      headers: ctx.dashHeaders,
      body: { snoozeUntil: '2020-01-01T00:00:00.000Z' }
    })).status, 400);

    const snoozeRes = await ctx.req('POST', `/api/reminders/${highPrio.id}/snooze`, {
      headers: ctx.dashHeaders,
      body: { snoozeMinutes: 5 }
    });
    assert.equal(snoozeRes.status, 200);
    assert.equal(snoozeRes.data.reminder.displayState, 'SNOOZED');

    // Advance clock past 5 minutes -> scheduler tick restores SNOOZED -> QUEUED & dispatches command once
    ctx.clockRef.nowMs += 6 * 60 * 1000;
    await ctx.scheduleService.runSchedulerTick(ctx.clockRef.nowMs);
    const restoredOverview = await ctx.req('GET', '/api/reminders/queue?refresh=1', { headers: ctx.dashHeaders });
    const restoredRem = restoredOverview.data.queued.find((r) => r.id === highPrio.id);
    assert.ok(restoredRem, `${label}: snoozed reminder restored to QUEUED`);
    assert.equal(restoredRem.displayState, 'QUEUED');

    // Second tick must NOT double-restore/double-dispatch
    const cmdCountBefore = (await ctx.storage.getDeviceCommands(deviceId, { refresh: true })).length;
    await ctx.scheduleService.runSchedulerTick(ctx.clockRef.nowMs + 1000);
    const cmdCountAfter = (await ctx.storage.getDeviceCommands(deviceId, { refresh: true })).length;
    assert.equal(cmdCountAfter, cmdCountBefore);

    // Expire a reminder cleanly -> EXPIRED keeps dismissSource=null & dismissedAt=null
    const expTarget = inserted[1];
    const expRes = await ctx.req('POST', `/api/reminders/${expTarget.id}/expire`, { headers: ctx.dashHeaders });
    assert.equal(expRes.status, 200);
    assert.equal(expRes.data.reminder.displayState, 'EXPIRED');
    assert.equal(expRes.data.reminder.dismissSource, null);
    assert.equal(expRes.data.reminder.dismissedAt, null);

    // Invalid transition: dismissing an EXPIRED reminder fails (409)
    assert.equal((await ctx.req('POST', `/api/reminders/${expTarget.id}/dismiss`, {
      headers: ctx.dashHeaders,
      body: {}
    })).status, 409);

    // 4. Firmware v4.4.0 backward-compatible sync & separation of Command ACK vs Reminder Dismissal
    // Queue reminder via scheduler tick cleanly
    const istParts = getZonedParts(new Date(ctx.clockRef.nowMs), 'Asia/Kolkata');
    const schedRemRes = await ctx.req('POST', '/api/calendar/reminders', {
      headers: ctx.dashHeaders,
      body: {
        title: '5 PM Stretch',
        message: 'Stand up and stretch!',
        type: 'ONE_TIME',
        startDate: istParts.dateStr,
        startTime: istParts.timeStr,
        enabled: true,
        timezone: 'Asia/Kolkata',
        priority: 3,
        persistentUntilTouch: true
      }
    });
    assert.equal(schedRemRes.status, 201);
    const timedRemId = schedRemRes.data.reminder.id;

    // Clear enough QUEUED items to ensure slot room for scheduled reminder if needed
    await ctx.req('POST', '/api/reminders/dismiss-batch', {
      headers: ctx.dashHeaders,
      body: { reminderIds: [inserted[2].id, inserted[4].id] }
    });

    const tickFire = await ctx.scheduleService.runSchedulerTick(ctx.clockRef.nowMs + 2000);
    const timedTrigger = tickFire.triggered.find((t) => t.reminderId === timedRemId);
    assert.ok(timedTrigger, `${label}: scheduled reminder triggered`);

    // Legacy v4.4.0 device sync WITHOUT any reminder fields works identically
    const legacySync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'CUSTOM_TEXT',
        sleeping: false,
        wifiConnected: true,
        waterCount: 0,
        acknowledgedIds: [timedTrigger.commandId]
      }
    });
    assert.equal(legacySync.status, 200);
    assert.deepEqual(legacySync.data.ackResult.acknowledged, [timedTrigger.commandId]);
    assert.equal(legacySync.data.activeReminders, undefined);

    // Command ACKNOWLEDGED must NOT mark the reminder DISMISSED!
    const calCheckAfterCmdAck = await ctx.req('GET', '/api/calendar/reminders', { headers: ctx.dashHeaders });
    const timedRemAfterCmdAck = calCheckAfterCmdAck.data.reminders.find((r) => r.id === timedRemId);
    assert.equal(timedRemAfterCmdAck.syncStatus, 'ACKNOWLEDGED');
    assert.equal(timedRemAfterCmdAck.displayState, 'QUEUED');

    // Invalid state transition: IDLE or EXPIRED cannot be snoozed
    assert.equal((await ctx.req('POST', `/api/reminders/${expTarget.id}/snooze`, {
      headers: ctx.dashHeaders,
      body: { snoozeMinutes: 5 }
    })).status, 409);

    // 5. v4.5+ device sync confirms activeReminderId -> DISPLAYED, then TOUCH dismiss -> DISMISSED (idempotent + stale guard)
    const displaySync = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'CUSTOM_TEXT',
        sleeping: false,
        wifiConnected: true,
        activeReminderId: timedRemId,
        reminderProtocolVersion: 2
      }
    });
    assert.equal(displaySync.status, 200);
    assert.ok(Array.isArray(displaySync.data.activeReminders));
    assert.equal(displaySync.data.activeReminders.some((r) => r.id === timedRemId && r.state === 'DISPLAYED'), true);

    // Stale slot dismissal must be rejected (409 STALE_DISMISSAL_ACK) and MUST NOT dismiss timedRemId
    const staleTouch = await ctx.req('POST', `/api/device/reminders/${timedRemId}/dismiss`, {
      headers: ctx.devHeaders,
      body: { dismissSource: 'TOUCH', slotKey: '2020-01-01T00:00' }
    });
    assert.equal(staleTouch.status, 409);
    assert.equal(staleTouch.data.error.code, 'STALE_DISMISSAL_ACK');

    // Valid physical touch dismissal -> DISMISSED
    const validTouch = await ctx.req('POST', `/api/device/reminders/${timedRemId}/dismiss`, {
      headers: ctx.devHeaders,
      body: { dismissSource: 'TOUCH', slotKey: timedRemAfterCmdAck.lastSlotKey }
    });
    assert.equal(validTouch.status, 200);
    assert.equal(validTouch.data.deduplicated, false);
    assert.equal(validTouch.data.reminder.displayState, 'DISMISSED');
    assert.equal(validTouch.data.reminder.dismissSource, 'TOUCH');

    // Duplicate touch dismissal -> idempotent
    const dupTouch = await ctx.req('POST', `/api/device/reminders/${timedRemId}/dismiss`, {
      headers: ctx.devHeaders,
      body: { dismissSource: 'TOUCH', slotKey: timedRemAfterCmdAck.lastSlotKey }
    });
    assert.equal(dupTouch.status, 200);
    assert.equal(dupTouch.data.deduplicated, true);
    assert.equal(dupTouch.data.reminder.dismissedAt, validTouch.data.reminder.dismissedAt);

    // Invalid transition after DISMISSED: cannot revert DISMISSED -> DISPLAYED directly
    await assert.rejects(
      () => ctx.reminderQueueService.confirmDisplayed(deviceId, timedRemId),
      { code: 'INVALID_STATE_TRANSITION' }
    );

    // Batch dismissal on reconnect via /api/device/sync handles valid, duplicate, stale, and missing safely
    const reconBatch = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        dismissedReminderIds: [urgentBirthday.id, timedRemId, '00000000-0000-4000-8000-999999999999']
      }
    });
    assert.equal(reconBatch.status, 200);
    assert.deepEqual(reconBatch.data.reminderSyncResult.dismissResult.dismissed, [urgentBirthday.id]);
    assert.deepEqual(reconBatch.data.reminderSyncResult.dismissResult.alreadyDismissed, [timedRemId]);
    assert.deepEqual(reconBatch.data.reminderSyncResult.dismissResult.notFound, ['00000000-0000-4000-8000-999999999999']);

    // Check log updated with TOUCH dismissal
    const schedLogs = await ctx.storage.getSchedules(deviceId, { refresh: true });
    const timedLog = schedLogs.reminderLogs.find((l) => l.reminderId === timedRemId);
    assert.equal(timedLog.dismissSource, 'TOUCH');
    assert.ok(timedLog.dismissedAt);

    // 6. Unknown reminder ID -> 404
    assert.equal((await ctx.req('POST', '/api/reminders/00000000-0000-4000-8000-888888888888/dismiss', {
      headers: ctx.dashHeaders,
      body: {}
    })).status, 404);
  } finally {
    await ctx.close();
  }
}

test('Stage 7.4: Persistent Reminder Queue, Lifecycle & Dismissal ACK on JsonStorageService', async () => {
  await runStage74Suite({
    clockRef: { nowMs: Date.parse('2026-12-20T12:00:00.000Z') },
    label: 'JsonStorageService'
  });
});

test('Stage 7.4: Persistent Reminder Queue, Lifecycle, Retry Rollback & Dismissal ACK on SupabaseStorageService', async () => {
  const stubClient = createSupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const clockRef = { nowMs: Date.parse('2026-12-20T12:00:00.000Z') };

  await runStage74Suite({
    makeStorage: () => new SupabaseStorageService({
      url: 'https://example.supabase.co',
      serviceRoleKey: 'stub-service-role-key',
      logger,
      client: stubClient
    }),
    clockRef,
    label: 'SupabaseStorageService'
  });

  // Explicit scheduler retry rollback test on transient Supabase command failure + recurring recurrence regression
  const supa = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    logger,
    client: stubClient
  });
  const ctx = await startStage74Server({ storage: supa, clockRef });
  try {
    const parts = getZonedParts(new Date(clockRef.nowMs), 'Asia/Kolkata');
    const dailyRes = await ctx.req('POST', '/api/calendar/reminders', {
      headers: ctx.dashHeaders,
      body: {
        title: 'Daily Walk',
        message: 'Evening walk time!',
        type: 'DAILY',
        startDate: parts.dateStr,
        startTime: parts.timeStr,
        enabled: true,
        timezone: 'Asia/Kolkata'
      }
    });
    assert.equal(dailyRes.status, 201);
    const dailyId = dailyRes.data.reminder.id;

    stubClient.failNextCommandInsertOnce();
    const failTick = await ctx.scheduleService.runSchedulerTick(clockRef.nowMs + 2000);
    assert.equal(failTick.triggered.length, 0);
    const rolledBack = (await ctx.storage.getReminders('CHITTI_001', { refresh: true })).find((r) => r.id === dailyId);
    assert.equal(rolledBack.triggerCount, 0);
    assert.equal(rolledBack.displayState, 'IDLE');

    // Retry next tick succeeds and preserves recurring enabled=true after dismissal
    const retryTick = await ctx.scheduleService.runSchedulerTick(clockRef.nowMs + 3000);
    assert.equal(retryTick.triggered.some((t) => t.reminderId === dailyId), true);

    const dismissDaily = await ctx.req('POST', `/api/reminders/${dailyId}/dismiss`, {
      headers: ctx.dashHeaders,
      body: { dismissSource: 'DASHBOARD' }
    });
    assert.equal(dismissDaily.status, 200);
    assert.equal(dismissDaily.data.reminder.displayState, 'DISMISSED');
    assert.equal(dismissDaily.data.reminder.enabled, true, 'Recurring reminder stays enabled after slot dismissal');
  } finally {
    await ctx.close();
  }
});
