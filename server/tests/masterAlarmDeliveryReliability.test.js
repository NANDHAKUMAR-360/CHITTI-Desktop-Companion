const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { JsonStorageService } = require('../src/services/storageService');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { createLogger } = require('../src/utils/logger');

const TEST_ENV = {
  port: 0,
  nodeEnv: 'test',
  deviceToken: 'master-test-device-token',
  defaultDeviceId: 'CHITTI_001',
  defaultTimezone: 'Asia/Kolkata',
  dashboardPasscode: 'master-test-passcode',
  dashboardSessionSecret: 'master-test-session-secret',
  geminiApiKey: '',
  enableReminderScheduler: false,
  logLevel: 'error'
};

async function startServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function apiReq(baseUrl, urlPath, { method = 'GET', body = null, token = null, deviceToken = null } = {}) {
  const headers = {};
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (deviceToken) headers['x-device-token'] = deviceToken;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}

async function login(baseUrl) {
  const res = await apiReq(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { passcode: TEST_ENV.dashboardPasscode }
  });
  assert.equal(res.status, 200);
  return res.json.token;
}

class FakeEsp32Simulator {
  constructor({ baseUrl, deviceToken, deviceId = 'CHITTI_001', firmwareVersion = '4.5.0' }) {
    this.baseUrl = baseUrl;
    this.deviceToken = deviceToken;
    this.deviceId = deviceId;
    this.firmwareVersion = firmwareVersion;
    this.online = true;
    this.sleeping = false;
    this.nightNow = false;
    this.forceSleep = false;
    this.emotion = 'NEUTRAL';
    this.page = 'FACE';
    this.ackBuffer = [];
    this.activeQueue = [];
    this.dismissedKeys = new Set();
    this.pendingReminderEvents = [];
    this.pendingWaterOps = [];
    this.waterCount = 0;
  }

  getDisplayedItem() {
    if (this.activeQueue.length === 0) return null;
    const sorted = [...this.activeQueue].sort((a, b) => (b.priority || 2) - (a.priority || 2));
    return sorted[0];
  }

  shouldWakeFor(item) {
    if (!item) return false;
    if ((item.priority || 2) >= 4) return true;
    if (this.nightNow || this.forceSleep) return false;
    return (item.priority || 2) >= 2;
  }

  async sync() {
    if (!this.online) throw new Error('Simulated ESP32 offline');
    const active = this.getDisplayedItem();
    const batchAcks = [...this.ackBuffer];
    const batchEvents = [...this.pendingReminderEvents];
    const batchWater = [...this.pendingWaterOps];

    const res = await apiReq(this.baseUrl, '/api/device/sync', {
      method: 'POST',
      deviceToken: this.deviceToken,
      body: {
        deviceId: this.deviceId,
        emotion: this.emotion,
        page: this.page === 'REMINDER' ? 'CUSTOM_TEXT' : this.page,
        sleeping: this.sleeping,
        nightNow: this.nightNow,
        wifiConnected: true,
        firmwareVersion: this.firmwareVersion,
        reminderProtocolVersion: 2,
        acknowledgedIds: batchAcks,
        activeReminderId: active ? active.id : '',
        reminderDisplayEvents: batchEvents,
        waterIntakeEvents: batchWater
      }
    });
    assert.equal(res.status, 200, `sync failed (${res.status}): ${JSON.stringify(res.json)}`);

    // Confirm sent ACK/event batches only on HTTP 200
    this.ackBuffer = this.ackBuffer.filter((id) => !batchAcks.includes(id));
    this.pendingReminderEvents = this.pendingReminderEvents.slice(batchEvents.length);
    this.pendingWaterOps = this.pendingWaterOps.slice(batchWater.length);

    if (res.json.hydrationState && Number.isInteger(res.json.hydrationState.waterCount)) {
      this.waterCount = res.json.hydrationState.waterCount;
    }

    const incoming = [
      ...(res.json.activeReminders || []),
      ...(res.json.queuedReminders || []),
      ...(res.json.occasionReminders || [])
    ];
    for (const item of incoming) {
      const k = `${item.id}:${item.slot || ''}`;
      if (this.dismissedKeys.has(k)) continue;
      if (!this.activeQueue.some((x) => x.id === item.id)) {
        this.activeQueue.push(item);
      }
    }

    // Evaluate active OLED reminder (matches fixed firmware ordering BEFORE CUSTOM_TEXT)
    const nextActive = this.getDisplayedItem();
    if (nextActive) {
      if (!this.sleeping || this.shouldWakeFor(nextActive)) {
        this.sleeping = false;
        this.page = 'REMINDER';
        if (!this.pendingReminderEvents.some((e) => e.reminderId === nextActive.id && e.event === 'DISPLAYED')) {
          this.pendingReminderEvents.push({
            reminderId: nextActive.id,
            event: 'DISPLAYED',
            slotKey: nextActive.slot || null
          });
        }
      }
    }

    for (const cmd of res.json.commands || []) {
      this.ackBuffer.push(cmd.id);
      if (cmd.type === 'CUSTOM_TEXT' && nextActive) {
        const dupMsg = cmd.payload?.text === nextActive.message && cmd.payload?.title === nextActive.title;
        if (dupMsg) continue;
      }
      if (cmd.type === 'SLEEP') {
        this.sleeping = true;
        this.forceSleep = true;
      } else if (cmd.type === 'WAKE') {
        this.sleeping = false;
        this.forceSleep = false;
      }
    }
    return res.json;
  }

  touchDismiss() {
    const active = this.getDisplayedItem();
    if (!active) return null;
    this.activeQueue = this.activeQueue.filter((x) => x.id !== active.id);
    this.dismissedKeys.add(`${active.id}:${active.slot || ''}`);
    this.pendingReminderEvents.push({
      reminderId: active.id,
      event: 'DISMISSED',
      dismissSource: 'TOUCH',
      slotKey: active.slot || null
    });
    if (this.activeQueue.length === 0) this.page = 'FACE';
    return active;
  }

  queueOfflineWater(opId, waterDate, delta = 1) {
    this.pendingWaterOps.push({ opId, delta, waterDate });
  }
}

test('Master Alarm & Reminder Suite: in-2m, midnight rollover, offline reconnect, dual alarms, restart, touch dismiss vs command ACK', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-master-1-'));
  const storePath = path.join(tmpDir, 'store.json');
  let nowMs = Date.parse('2026-12-20T18:27:10.000Z'); // 23:57:10 IST on 2026-12-20

  const bootBackend = async (extra = {}) => {
    const appRes = createApp({
      ...TEST_ENV,
      storage: new JsonStorageService(storePath, createLogger('error')),
      reminderNowFn: () => nowMs,
      ...extra
    });
    await appRes.storage.init();
    const { server, baseUrl } = await startServer(appRes.app);
    return { ...appRes, server, baseUrl };
  };

  let ctx = await bootBackend();
  try {
    let token = await login(ctx.baseUrl);
    const sim = new FakeEsp32Simulator({ baseUrl: ctx.baseUrl, deviceToken: TEST_ENV.deviceToken });
    await sim.sync();

    // 1. Schedule alarm 2 minutes ahead (23:59 IST) & two alarms across midnight (00:01 IST next day)
    const a1 = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: {
        title: 'Alarm In 2m',
        message: 'Two minute check',
        type: 'ONE_TIME',
        startDate: '2026-12-20',
        startTime: '23:59',
        isAlarm: true,
        reminderCategory: 'ALARM',
        priority: 4,
        timezone: 'Asia/Kolkata'
      }
    });
    assert.equal(a1.status, 201);

    const a2 = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: {
        title: 'Midnight Alarm A',
        message: 'Post-midnight first',
        type: 'ONE_TIME',
        startDate: '2026-12-21',
        startTime: '00:01',
        isAlarm: true,
        reminderCategory: 'ALARM',
        priority: 4,
        timezone: 'Asia/Kolkata'
      }
    });
    const a3 = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: {
        title: 'Midnight Alarm B',
        message: 'Post-midnight second',
        type: 'ONE_TIME',
        startDate: '2026-12-21',
        startTime: '00:01',
        isAlarm: true,
        reminderCategory: 'ALARM',
        priority: 4,
        timezone: 'Asia/Kolkata'
      }
    });
    assert.equal(a2.status, 201);
    assert.equal(a3.status, 201);

    // 2. Simulate backend restart BEFORE alarm fires (with short offline threshold to test real offline detection)
    await new Promise((r) => ctx.server.close(r));
    ctx = await bootBackend({ deviceOfflineThresholdMs: 20 });
    token = await login(ctx.baseUrl);
    sim.baseUrl = ctx.baseUrl;

    // 3. Fire 23:59 IST alarm while device is temporarily OFFLINE and SLEEPING at night
    sim.online = false;
    sim.sleeping = true;
    sim.nightNow = true;
    await new Promise((r) => setTimeout(r, 35));
    nowMs = Date.parse('2026-12-20T18:29:05.000Z'); // 23:59:05 IST
    const t1 = await ctx.scheduleService.runSchedulerTick(nowMs);
    assert.equal(t1.triggered.length, 1);

    // Verify lifecycle while device is offline
    const remListOffline = await apiReq(ctx.baseUrl, '/api/calendar/reminders', { token });
    const firedOffline = remListOffline.json.reminders.find((r) => r.id === a1.json.reminder.id);
    assert.equal(firedOffline.transportStatus, 'DEVICE_OFFLINE');
    assert.equal(firedOffline.userStatus, 'QUEUED');

    // 4. Reconnect ESP32 -> priority 4 ALARM MUST wake CHITTI even during nightNow=true
    sim.online = true;
    await sim.sync();
    assert.equal(sim.sleeping, false, 'CRITICAL alarm must wake sleeping CHITTI even at night');
    assert.equal(sim.page, 'REMINDER');
    assert.equal(sim.getDisplayedItem().id, a1.json.reminder.id);

    // Second sync delivers command ACK & DISPLAYED event -> verify SEPARATE command ACK vs user dismissal!
    await sim.sync();
    const remDisplayed = (await apiReq(ctx.baseUrl, '/api/calendar/reminders', { token })).json.reminders
      .find((r) => r.id === a1.json.reminder.id);
    assert.equal(remDisplayed.transportStatus, 'ACKNOWLEDGED');
    assert.equal(remDisplayed.userStatus, 'DISPLAYED');

    // Touch dismiss -> userStatus becomes DISMISSED_TOUCH
    sim.touchDismiss();
    await sim.sync();
    const remDismissed = (await apiReq(ctx.baseUrl, '/api/calendar/reminders', { token })).json.reminders
      .find((r) => r.id === a1.json.reminder.id);
    assert.equal(remDismissed.transportStatus, 'ACKNOWLEDGED');
    assert.equal(remDismissed.userStatus, 'DISMISSED_TOUCH');

    // 5. Scheduler restart / re-tick MUST NOT duplicate already-fired 23:59 alarm
    const t1Dup = await ctx.scheduleService.runSchedulerTick(nowMs + 5000);
    assert.equal(t1Dup.triggered.length, 0);

    // 6. Advance across midnight to 00:01 IST (2026-12-21) -> both simultaneous alarms trigger!
    nowMs = Date.parse('2026-12-20T18:31:05.000Z'); // 2026-12-21 00:01:05 IST
    const tMid = await ctx.scheduleService.runSchedulerTick(nowMs);
    assert.equal(tMid.triggered.length, 2, 'Two alarms scheduled in same minute across midnight must both fire');
    await sim.sync();
    assert.equal(sim.activeQueue.length, 2);
  } finally {
    await new Promise((r) => ctx.server.close(r));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Master Birthdays, Duplicates, Restart Water Idempotency, Expiry, Retrying Lifecycle & Study/Tomorrow NLU', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-master-2-'));
  const storePath = path.join(tmpDir, 'store.json');
  let nowMs = Date.parse('2026-12-20T04:00:00.000Z'); // 09:30 IST

  const bootBackend = async () => {
    const appRes = createApp({
      ...TEST_ENV,
      storage: new JsonStorageService(storePath, createLogger('error')),
      reminderNowFn: () => nowMs,
      hydrationNowFn: () => nowMs,
      aiNowFn: () => nowMs
    });
    await appRes.storage.init();
    const { server, baseUrl } = await startServer(appRes.app);
    return { ...appRes, server, baseUrl };
  };

  let ctx = await bootBackend();
  try {
    let token = await login(ctx.baseUrl);
    const sim = new FakeEsp32Simulator({ baseUrl: ctx.baseUrl, deviceToken: TEST_ENV.deviceToken });

    // A. Two yearly birthdays on same day
    const b1 = await apiReq(ctx.baseUrl, '/api/calendar/events', {
      method: 'POST',
      token,
      body: { title: 'Asha Birthday', personName: 'Asha', date: '2026-12-20', time: '09:00', type: 'BIRTHDAY', repeat: 'YEARLY', reminderEnabled: true }
    });
    const b2 = await apiReq(ctx.baseUrl, '/api/calendar/events', {
      method: 'POST',
      token,
      body: { title: 'Vikram Birthday', personName: 'Vikram', date: '2026-12-20', time: '09:00', type: 'BIRTHDAY', repeat: 'YEARLY', reminderEnabled: true }
    });
    assert.equal(b1.status, 201);
    assert.equal(b2.status, 201);

    const syncRes = await sim.sync();
    assert.equal(syncRes.occasionReminders.length, 2, 'Two birthdays on same day must both appear in occasionReminders');

    // B. Duplicate reminder dedupeKey protection
    const d1 = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: { title: 'Unique Meds', message: 'Take tablet', type: 'ONE_TIME', startDate: '2026-12-21', startTime: '08:00', dedupeKey: 'dup_key_1' }
    });
    const d2 = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: { title: 'Unique Meds', message: 'Take tablet', type: 'ONE_TIME', startDate: '2026-12-21', startTime: '08:00', dedupeKey: 'dup_key_1' }
    });
    assert.equal(d1.status, 201);
    assert.equal(d2.status, 409);

    // C. Reconnect & Retry lifecycle: deliver without ACK, then sync again -> RETRYING
    const retryRem = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: { title: 'Retry Alarm', message: 'Test retry state', type: 'ONE_TIME', startDate: '2026-12-20', startTime: '09:30', isAlarm: true }
    });
    assert.equal(retryRem.status, 201);
    await ctx.scheduleService.runSchedulerTick(nowMs);
    await sim.sync(); // receives command
    sim.ackBuffer = []; // drop ACK to simulate reboot/loss before ACK
    await sim.sync(); // device polls again without ACKing previous command -> RETRYING
    const remsRetry = await apiReq(ctx.baseUrl, '/api/calendar/reminders', { token });
    const retryingItem = remsRetry.json.reminders.find((r) => r.id === retryRem.json.reminder.id);
    assert.equal(retryingItem?.syncStatus, 'RETRYING', 'Repeated unacked delivery must report RETRYING');

    // D. Water opId idempotency across backend restart
    sim.queueOfflineWater('wop_persist_1', '2026-12-20', 1);
    await sim.sync();
    assert.equal(sim.waterCount, 1);
    await new Promise((r) => ctx.server.close(r));
    ctx = await bootBackend();
    token = await login(ctx.baseUrl);
    sim.baseUrl = ctx.baseUrl;
    sim.queueOfflineWater('wop_persist_1', '2026-12-20', 1); // replay exact opId after restart
    const replaySync = await sim.sync();
    assert.equal(replaySync.hydrationState.waterCount, 1, 'Replayed water opId must remain idempotent across backend restart');

    // E. Expiry persistence across restart
    const expRem = await apiReq(ctx.baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: {
        title: 'Short Flash',
        message: 'Expires fast',
        type: 'ONE_TIME',
        startDate: '2026-12-20',
        startTime: '09:30',
        expiresAt: '2026-12-20T04:05:00.000Z'
      }
    });
    assert.equal(expRem.status, 201);
    nowMs = Date.parse('2026-12-20T04:06:00.000Z');
    await ctx.scheduleService.runSchedulerTick(nowMs);
    await new Promise((r) => ctx.server.close(r));
    ctx = await bootBackend();
    token = await login(ctx.baseUrl);
    const remsAfterExp = await apiReq(ctx.baseUrl, '/api/calendar/reminders', { token });
    const expiredFound = remsAfterExp.json.reminders.find((r) => r.id === expRem.json.reminder.id);
    assert.equal(expiredFound.displayState, 'EXPIRED');
    assert.equal(expiredFound.userStatus, 'EXPIRED');

    // F. AI Chat NLU: "Tomorrow at 3 PM remind me to send an email" & "Remind me to study for one hour"
    const aiTomorrow = await apiReq(ctx.baseUrl, '/api/ai/chat', {
      method: 'POST',
      token,
      body: { message: 'Tomorrow at 3 PM remind me to send an email', sessionId: 'nlu-s1' }
    });
    assert.equal(aiTomorrow.status, 200);
    assert.equal(aiTomorrow.json.reminderAction?.status, 'CONFIRMATION_REQUIRED');
    assert.equal(aiTomorrow.json.reminderAction?.proposal?.startDate, '2026-12-21');
    assert.equal(aiTomorrow.json.reminderAction?.proposal?.startTime, '15:00');

    const aiStudy = await apiReq(ctx.baseUrl, '/api/ai/chat', {
      method: 'POST',
      token,
      body: { message: 'Remind me to study for one hour', sessionId: 'nlu-s2' }
    });
    assert.equal(aiStudy.status, 200);
    assert.equal(aiStudy.json.reminderAction?.status, 'NEEDS_CLARIFICATION');
    const aiStudyConfirm = await apiReq(ctx.baseUrl, '/api/ai/chat', {
      method: 'POST',
      token,
      body: { message: 'in 1 hour', sessionId: 'nlu-s2' }
    });
    assert.equal(aiStudyConfirm.status, 200);
    assert.equal(aiStudyConfirm.json.reminderAction?.status, 'CONFIRMATION_REQUIRED');
  } finally {
    await new Promise((r) => ctx.server.close(r));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('SupabaseStorageService gracefully strips missing 005-007 columns and surfaces schemaWarnings on /api/health', async () => {
  const seenPayloads = [];
  const fakeClient = {
    from(table) {
      return {
        select() {
          const chain = {
            eq() { return chain; },
            order() { return chain; },
            limit() { return chain; },
            async maybeSingle() { return { data: null, error: null }; },
            async maybeSingle() {
              if (table === 'chitti_hydration_state') {
                return { data: null, error: { message: "Could not find the table 'public.chitti_hydration_state' in the schema cache" } };
              }
              return { data: null, error: null };
            },
            then(resolve) { resolve({ data: [], error: null }); }
          };
          return chain;
        },
        async upsert(rows) {
          seenPayloads.push({ table, rows: structuredClone(rows) });
          const first = rows[0] || {};
          if (table === 'chitti_reminders' && Object.prototype.hasOwnProperty.call(first, 'is_alarm')) {
            return { error: { message: "Could not find the 'is_alarm' column of 'chitti_reminders' in the schema cache" } };
          }
          if (table === 'chitti_reminders' && Object.prototype.hasOwnProperty.call(first, 'animation_preset')) {
            return { error: { message: "Could not find the 'animation_preset' column of 'chitti_reminders' in the schema cache" } };
          }
          return { error: null };
        },
        delete() {
          return { in: async () => ({ error: null }) };
        }
      };
    }
  };

  const storage = new SupabaseStorageService({ client: fakeClient, logger: createLogger('error') });
  const appRes = createApp({ ...TEST_ENV, storage });
  const { server, baseUrl } = await startServer(appRes.app);
  try {
    const token = await login(baseUrl);
    const created = await apiReq(baseUrl, '/api/calendar/reminders', {
      method: 'POST',
      token,
      body: {
        title: 'Fallback Alarm',
        message: 'Check compat',
        type: 'ONE_TIME',
        startDate: '2026-12-21',
        startTime: '07:00',
        isAlarm: true
      }
    });
    assert.equal(created.status, 201);
    assert.ok(seenPayloads.length >= 3);
    // Simulate v4.5.0 device sync when chitti_hydration_state table (migration 005) does not exist yet
    const sync004 = await apiReq(baseUrl, '/api/device/sync', {
      method: 'POST',
      deviceToken: TEST_ENV.deviceToken,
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
    assert.equal(sync004.status, 200);
    const health = await apiReq(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.json.schemaWarnings.includes('chitti_reminders.is_alarm'));
    assert.ok(health.json.schemaWarnings.includes('chitti_reminders.animation_preset'));
    assert.ok(health.json.schemaWarnings.includes('chitti_hydration_state.missing_table'));
  } finally {
    await new Promise((r) => server.close(r));
  }
});
