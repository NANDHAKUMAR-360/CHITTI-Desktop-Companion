const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const { JsonStorageService } = require('../src/services/storageService');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { parseNaturalLanguageReminder } = require('../src/services/reminderIntentParser');
const { doesCalendarEventMatchDate } = require('../src/services/scheduleService');
const { createLogger } = require('../src/utils/logger');

const TEST_ENV = {
  port: 0,
  nodeEnv: 'test',
  deviceToken: 'test-device-token-s78',
  defaultDeviceId: 'CHITTI_001',
  defaultTimezone: 'Asia/Kolkata',
  dashboardPasscode: 'test-passcode-s78',
  dashboardSessionSecret: 'test-session-secret-s78',
  geminiApiKey: '',
  enableReminderScheduler: false,
  logLevel: 'error'
};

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

  return {
    tables,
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

async function startTestApp(overrides = {}) {
  const created = createApp({ ...TEST_ENV, ...overrides });
  const server = await new Promise((resolve) => {
    const s = created.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return { ...created, server, baseUrl };
}

async function loginCookie(baseUrl) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: TEST_ENV.dashboardPasscode })
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  return data.token;
}

async function apiReq(baseUrl, pathname, { method = 'GET', body, token, deviceToken } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (deviceToken) headers['x-device-token'] = deviceToken;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

test('Stage 7.8 AI NLU: parses natural-language alarms, weddings & festivals cleanly', () => {
  const fixedNowMs = Date.parse('2026-12-20T04:00:00.000Z'); // 09:30 IST

  const alarmDraft = parseNaturalLanguageReminder('Set an alarm today at 3 PM for my meeting', {
    deviceId: 'CHITTI_001',
    nowMs: fixedNowMs,
    timezone: 'Asia/Kolkata'
  });
  assert.equal(alarmDraft.intentType, 'CREATE_REMINDER');
  assert.equal(alarmDraft.reminderData.isAlarm, true);
  assert.equal(alarmDraft.reminderData.reminderCategory, 'ALARM');
  assert.equal(alarmDraft.reminderData.animationPreset, 'ALARM_PULSE');
  assert.equal(alarmDraft.reminderData.priority, 4);
  assert.equal(alarmDraft.reminderData.startDate, '2026-12-20');
  assert.equal(alarmDraft.reminderData.startTime, '15:00');
  assert.equal(alarmDraft.reminderData.title, 'Meeting');

  const weddingDraft = parseNaturalLanguageReminder('Remind me every year on 2026-12-24 at 9 AM about Wedding Anniversary', {
    deviceId: 'CHITTI_001',
    nowMs: fixedNowMs,
    timezone: 'Asia/Kolkata'
  });
  assert.equal(weddingDraft.reminderData.reminderCategory, 'WEDDING');
  assert.equal(weddingDraft.reminderData.animationPreset, 'WEDDING_HEARTS');

  const festDraft = parseNaturalLanguageReminder('Remind me tomorrow at 8 AM for Diwali Celebration', {
    deviceId: 'CHITTI_001',
    nowMs: fixedNowMs,
    timezone: 'Asia/Kolkata'
  });
  assert.equal(festDraft.reminderData.reminderCategory, 'FESTIVAL');
  assert.equal(festDraft.reminderData.animationPreset, 'FESTIVAL_LANTERN');
});

test('Stage 7.8 Yearly Recurrence: preserves original MM-DD and supports Feb 29 leap-year fallback', () => {
  const bday = {
    id: 'b1',
    date: '2024-02-29',
    repeat: 'YEARLY'
  };
  assert.equal(doesCalendarEventMatchDate(bday, '2026-02-28'), true);
  assert.equal(doesCalendarEventMatchDate(bday, '2027-02-28'), true);
  assert.equal(doesCalendarEventMatchDate(bday, '2028-02-29'), true);
  assert.equal(doesCalendarEventMatchDate(bday, '2026-03-01'), false);

  const oneTime = { id: 'o1', date: '2026-12-24', repeat: 'NONE' };
  assert.equal(doesCalendarEventMatchDate(oneTime, '2026-12-24'), true);
  assert.equal(doesCalendarEventMatchDate(oneTime, '2027-12-24'), false);
});

async function runFullStage78Integration({ storageFactory, label }) {
  let nowMs = Date.parse('2026-12-20T04:00:00.000Z'); // 09:30 IST
  const storage = storageFactory();
  const { scheduleService, server, baseUrl } = await startTestApp({
    storage,
    reminderNowFn: () => nowMs
  });

  try {
    const token = await loginCookie(baseUrl);

    // 1. Mood Sync Default ON + Settings persistence + proactive settings preservation
    await storage.upsertSettings('CHITTI_001', () => ({
      proactive: { enabled: true, timezone: 'Asia/Kolkata' }
    }));
    const s0 = await apiReq(baseUrl, '/api/dashboard/settings?deviceId=CHITTI_001', { token });
    assert.equal(s0.status, 200);
    assert.equal(s0.json.settings.moodSyncEnabled, true, `${label}: moodSyncEnabled must default ON`);
    assert.equal(s0.json.settings.displayTextAlign, 'LEFT');
    assert.equal(s0.json.settings.displayTextSize, 'MEDIUM');

    const s1 = await apiReq(baseUrl, '/api/dashboard/settings', {
      method: 'PUT',
      token,
      body: {
        deviceId: 'CHITTI_001',
        moodSyncEnabled: false,
        displayTextAlign: 'CENTER',
        displayTextSize: 'LARGE'
      }
    });
    assert.equal(s1.status, 200);
    assert.equal(s1.json.settings.moodSyncEnabled, false);
    assert.equal(s1.json.settings.displayTextAlign, 'CENTER');
    assert.equal(s1.json.settings.displayTextSize, 'LARGE');

    const rawSettings = await storage.getSettings('CHITTI_001');
    assert.equal(rawSettings.proactive.enabled, true, `${label}: updating dashboard prefs must not wipe proactive prefs`);

    // 2. CUSTOM_TEXT Display Studio align + size + backward compatibility
    const customCmd = await apiReq(baseUrl, '/api/commands/display', {
      method: 'POST',
      token,
      body: {
        deviceId: 'CHITTI_001',
        title: 'MEETING',
        text: 'Standup at 3 PM',
        align: 'CENTER',
        textSize: 'LARGE',
        durationMs: 8000
      }
    });
    assert.equal(customCmd.status, 201);
    assert.equal(customCmd.json.command.payload.align, 'CENTER');
    assert.equal(customCmd.json.command.payload.textSize, 'LARGE');

    const badCustom = await apiReq(baseUrl, '/api/commands/display', {
      method: 'POST',
      token,
      body: {
        deviceId: 'CHITTI_001',
        text: 'Bad size',
        align: 'DIAGONAL'
      }
    });
    assert.equal(badCustom.status, 400);

    // 3. Calendar Events with Category Animation Presets + Edit Without Duplicate Reminders
    const weddingEv = await apiReq(baseUrl, '/api/calendar/events', {
      method: 'POST',
      token,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Sarah & Arun Wedding',
        type: 'WEDDING',
        date: '2026-12-20',
        time: '18:00',
        repeat: 'YEARLY',
        reminderEnabled: true
      }
    });
    assert.equal(weddingEv.status, 201);
    assert.equal(weddingEv.json.event.animationPreset, 'WEDDING_HEARTS');
    const origLinkedRemId = weddingEv.json.event.linkedReminderId;
    assert.ok(origLinkedRemId);

    const editedWedding = await apiReq(baseUrl, `/api/calendar/events/${weddingEv.json.event.id}`, {
      method: 'PUT',
      token,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Sarah & Arun Anniversary',
        type: 'FESTIVAL',
        animationPreset: 'FESTIVAL_LANTERN'
      }
    });
    assert.equal(editedWedding.status, 200);
    assert.equal(editedWedding.json.event.linkedReminderId, origLinkedRemId);
    assert.equal(editedWedding.json.event.animationPreset, 'FESTIVAL_LANTERN');

    const allRemindersAfterEdit = await apiReq(baseUrl, '/api/calendar/reminders?deviceId=CHITTI_001', { token });
    assert.equal(allRemindersAfterEdit.status, 200);
    const matchingSource = allRemindersAfterEdit.json.reminders.filter((r) => r.sourceEventId === weddingEv.json.event.id);
    assert.equal(matchingSource.length, 1, `${label}: editing event must never duplicate linked reminder`);
    assert.equal(matchingSource[0].animationPreset, 'FESTIVAL_LANTERN');

    // 4. Smart Alarm creation (API + AI confirmation flow) + Trigger & Compact Sync Payload
    const aiProp = await apiReq(baseUrl, '/api/ai/chat', {
      method: 'POST',
      token,
      body: {
        deviceId: 'CHITTI_001',
        sessionId: 's78-alarm',
        message: 'Set an alarm today at 3 PM for my meeting'
      }
    });
    assert.equal(aiProp.status, 200);
    assert.equal(aiProp.json.reminderAction?.status, 'CONFIRMATION_REQUIRED');
    const aiConfirm = await apiReq(baseUrl, '/api/ai/chat', {
      method: 'POST',
      token,
      body: {
        deviceId: 'CHITTI_001',
        sessionId: 's78-alarm',
        message: 'Yes'
      }
    });
    assert.equal(aiConfirm.status, 200);
    assert.equal(aiConfirm.json.reminderAction?.status, 'CONFIRMED');
    const alarmRem = aiConfirm.json.reminderAction.reminder;
    assert.equal(alarmRem.isAlarm, true);
    assert.equal(alarmRem.reminderCategory, 'ALARM');
    assert.equal(alarmRem.animationPreset, 'ALARM_PULSE');
    assert.equal(alarmRem.startTime, '15:00');

    // Advance time to 15:00 IST (09:30 UTC) and run scheduler tick
    nowMs = Date.parse('2026-12-20T09:30:05.000Z');
    await scheduleService.runSchedulerTick(nowMs);

    // Sync from ESP32 and inspect queuedReminders + occasionReminders
    const devSync = await apiReq(baseUrl, '/api/device/sync', {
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
    assert.equal(devSync.status, 200);
    const alarmCompact = (devSync.json.queuedReminders || []).find((r) => r.id === alarmRem.id);
    assert.ok(alarmCompact, `${label}: alarm must appear in queuedReminders at 15:00 IST`);
    assert.equal(alarmCompact.category, 'ALARM');
    assert.equal(alarmCompact.anim, 'ALARM_PULSE');
    assert.equal(alarmCompact.time, '15:00');
    assert.equal(alarmCompact.isAlarm, true);

    const occCompact = (devSync.json.occasionReminders || []).find((o) => o.id === weddingEv.json.event.id);
    assert.ok(occCompact, `${label}: edited festival occasion must appear in occasionReminders`);
    assert.equal(occCompact.anim, 'FESTIVAL_LANTERN');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Stage 7.8 Integration on JsonStorageService', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s78-json-'));
  const filePath = path.join(tmpDir, 'store.json');
  try {
    await runFullStage78Integration({
      label: 'JsonStorage',
      storageFactory: () => new JsonStorageService(filePath, createLogger('error'))
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 7.8 Integration on SupabaseStorageService', async () => {
  const stub = createSupabaseStub();
  await runFullStage78Integration({
    label: 'SupabaseStorage',
    storageFactory: () =>
      new SupabaseStorageService({
        client: stub,
        logger: createLogger('error')
      })
  });
});

test('Stage 7.8 Fix 1, 3 & 4: Mood Sync offline/reconnect reconciliation & OLED proportional/SMALL wrapping', async () => {
  const { pathToFileURL } = require('node:url');
  const prefsMod = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/utils/preferencesSync.js')).href);
  const oledMod = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/utils/oledRenderer.js')).href);

  // New install defaults Mood Sync ON
  const fresh = prefsMod.readDashboardPrefsState(null, {});
  assert.equal(fresh.values.moodSyncEnabled, true);

  // Offline/locked toggle OFF sets dirty=true and MUST NOT be overwritten by older backend settings on unlock/reconnect
  const metaDirty = prefsMod.markPrefDirty(prefsMod.createDefaultPrefsMeta(), 'moodSyncEnabled', 2000);
  const recOffline = prefsMod.reconcileRemoteSettings({
    localValues: { moodSyncEnabled: false, displayTextAlign: 'LEFT', displayTextSize: 'MEDIUM' },
    hasExplicit: { moodSyncEnabled: true, displayTextAlign: false, displayTextSize: false },
    meta: metaDirty,
    remoteSettings: { moodSyncEnabled: true, displayTextAlign: 'CENTER', displayTextSize: 'LARGE' },
    remoteUpdatedAt: '2026-12-20T00:00:01.000Z'
  });
  assert.equal(recOffline.nextValues.moodSyncEnabled, false, 'Dirty offline OFF must survive login/reconnect');
  assert.equal(recOffline.dirtyPatch.moodSyncEnabled, false, 'Must queue dirty OFF for backend flush');
  assert.equal(recOffline.nextValues.displayTextAlign, 'CENTER', 'Non-dirty remote alignment adopts cleanly');

  // Non-dirty local value IS updated if remote is strictly newer
  const recNewerRemote = prefsMod.reconcileRemoteSettings({
    localValues: { moodSyncEnabled: true, displayTextAlign: 'LEFT', displayTextSize: 'MEDIUM' },
    hasExplicit: { moodSyncEnabled: true, displayTextAlign: true, displayTextSize: true },
    meta: { moodSyncUpdatedAt: Date.parse('2026-12-20T10:00:00.000Z'), moodSyncDirty: false },
    remoteSettings: { moodSyncEnabled: false, displayTextAlign: 'LEFT', displayTextSize: 'MEDIUM' },
    remoteUpdatedAt: '2026-12-20T10:05:00.000Z'
  });
  assert.equal(recNewerRemote.nextValues.moodSyncEnabled, false);

  // Fix 3 & 4: Proportional XLARGE wraps narrower wide words & SMALL ellipsis preserves >17 chars cleanly
  const wideXl = oledMod.wrapOledLines('WWWWWWWWWWWWWWWWWWWW', 2, 12, {
    textSize: 'XLARGE',
    hasTitle: true,
    applyEllipsis: true
  });
  assert.ok(wideXl.lines[0].length <= 9, `Wide uppercase XLARGE line must wrap under 120px (got len=${wideXl.lines[0].length})`);
  assert.equal(wideXl.truncated, true);
  assert.ok(wideXl.lines[1].endsWith('...'));

  const longSmall = Array.from({ length: 7 }, () => '123456789012345678901234').join(' ');
  const smallWrap = oledMod.wrapOledLines(longSmall, 5, 24, {
    textSize: 'SMALL',
    hasTitle: true,
    applyEllipsis: true
  });
  assert.equal(smallWrap.truncated, true);
  assert.equal(smallWrap.lines.length, 5);
  assert.equal(smallWrap.lines[4], '123456789012345678901...');
});
