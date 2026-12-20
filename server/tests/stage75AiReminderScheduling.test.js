const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('path');

const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { computeNextRunEpochMs } = require('../src/services/scheduleService');
const {
  parseNaturalLanguageReminder,
  parseConfirmationTurn,
  validateGeminiReminderIntent
} = require('../src/services/reminderIntentParser');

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

  let failNextReminderWrite = false;

  return {
    tables,
    failNextReminderWriteOnce() {
      failNextReminderWrite = true;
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
          if (tableName === 'chitti_reminders' && failNextReminderWrite) {
            failNextReminderWrite = false;
            return { error: { message: 'Simulated Supabase reminder upsert failure' } };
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

async function startStage75Server({
  storage = null,
  clockRef = { nowMs: Date.parse('2026-12-20T06:30:00.000Z') }, // 2026-12-20 12:00 IST (Sunday)
  pendingIntentTtlMs = 5 * 60 * 1000,
  aiClientFactory = null
} = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s75-'));
  const storageFile = path.join(tmpDir, 'store.json');
  const passcode = 'stage75-passcode-1234';
  const deviceToken = 'stage75-device-token-1234';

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
    dashboardSessionSecret: 'stage75-session-secret-0123456789abcdef',
    enableReminderScheduler: false,
    reminderCheckIntervalMs: 60000,
    geminiApiKey: aiClientFactory ? 'mock-gemini-key' : '',
    geminiModel: 'gemini-2.5-flash',
    aiClientFactory,
    reminderNowFn: () => clockRef.nowMs,
    hydrationNowFn: () => clockRef.nowMs,
    aiNowFn: () => clockRef.nowMs,
    pendingIntentTtlMs
  });

  const server = await new Promise((resolve) => {
    const s = bundle.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(method, urlPath, { body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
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

  return { req, dashHeaders, devHeaders, clockRef, storage: bundle.storage, aiClientFactory, stop };
}

test('Stage 7.5 Unit Parser: Asia/Kolkata dates, relative times, weekdays, ambiguity, invalid dates, past time, monthly clamping & security', () => {
  // Base clock: Sunday 2026-12-20 12:00:00 IST (06:30:00Z)
  const baseNoonIst = Date.parse('2026-12-20T06:30:00.000Z');
  // Base clock evening: Sunday 2026-12-20 19:22:00 IST (13:52:00Z)
  const baseEveningIst = Date.parse('2026-12-20T13:52:00.000Z');

  // 1. Today at 5 PM
  const today5 = parseNaturalLanguageReminder('Remind me today at 5 PM to submit assignment', { nowMs: baseNoonIst });
  assert.equal(today5.intentType, 'CREATE_REMINDER');
  assert.equal(today5.reminderData.startDate, '2026-12-20');
  assert.equal(today5.reminderData.startTime, '17:00');
  assert.equal(today5.reminderData.type, 'ONE_TIME');

  // 2. Tomorrow at 10 AM
  const tmrw10 = parseNaturalLanguageReminder('Tomorrow at 10 AM, remind me to submit my assignment.', { nowMs: baseNoonIst });
  assert.equal(tmrw10.intentType, 'CREATE_REMINDER');
  assert.equal(tmrw10.reminderData.startDate, '2026-12-21');
  assert.equal(tmrw10.reminderData.startTime, '10:00');

  // 3. Relative minutes & hours
  const rel10 = parseNaturalLanguageReminder('Remind me in 10 minutes to take a break', { nowMs: baseNoonIst });
  assert.equal(rel10.reminderData.startDate, '2026-12-20');
  assert.equal(rel10.reminderData.startTime, '12:10');

  const rel2h = parseNaturalLanguageReminder('After 2 hours remind me to stretch', { nowMs: baseNoonIst });
  assert.equal(rel2h.reminderData.startTime, '14:00');

  const relWaterOnce = parseNaturalLanguageReminder('In 2 hours remind me to drink water', { nowMs: baseNoonIst });
  assert.equal(relWaterOnce.intentType, 'CREATE_REMINDER');
  assert.equal(relWaterOnce.reminderData.startTime, '14:00');

  // 4. Cross-year date ("January 15 at 10 AM" -> 2027-01-15) & DD/MM/YYYY
  const jan15 = parseNaturalLanguageReminder('Remind me on January 15 at 10 AM to renew pass', { nowMs: baseNoonIst });
  assert.equal(jan15.reminderData.startDate, '2027-01-15');
  assert.equal(jan15.reminderData.startTime, '10:00');

  const dmy = parseNaturalLanguageReminder('Remind me on 15/01/2027 at 10 AM to pay fees', { nowMs: baseNoonIst });
  assert.equal(dmy.reminderData.startDate, '2027-01-15');
  assert.equal(dmy.reminderData.startTime, '10:00');

  // 5. Weekdays & Weekly / Daily / Weekday / Yearly / Monthly
  const everyMon = parseNaturalLanguageReminder('Every Monday at 9 AM remind me about standup', { nowMs: baseNoonIst });
  assert.equal(everyMon.intentType, 'CREATE_RECURRING_REMINDER');
  assert.equal(everyMon.reminderData.type, 'WEEKLY');
  assert.deepEqual(everyMon.reminderData.repeatDaysOfWeek, [1]);
  assert.equal(everyMon.reminderData.startDate, '2026-12-21');

  const nextFri = parseNaturalLanguageReminder('Next Friday at 5 PM remind me about demo', { nowMs: baseNoonIst });
  assert.equal(nextFri.reminderData.type, 'ONE_TIME');
  assert.equal(nextFri.reminderData.startDate, '2026-12-25');

  const everyWeekday = parseNaturalLanguageReminder('Every weekday at 8:30 AM remind me to check mail', { nowMs: baseNoonIst });
  assert.equal(everyWeekday.reminderData.type, 'WEEKLY');
  assert.deepEqual(everyWeekday.reminderData.repeatDaysOfWeek, [1, 2, 3, 4, 5]);
  assert.equal(everyWeekday.reminderData.startDate, '2026-12-21'); // Mon

  const momBday = parseNaturalLanguageReminder("Mom's birthday is March 14", { nowMs: baseNoonIst });
  assert.equal(momBday.reminderData.type, 'YEARLY_BIRTHDAY');
  assert.equal(momBday.reminderData.startDate, '2027-03-14');
  assert.equal(momBday.reminderData.startTime, '09:00');
  assert.equal(momBday.reminderData.reminderCategory, 'BIRTHDAY');

  // 6. Monthly 31st + month-end clamping across Dec -> Jan -> Feb -> Mar
  const monthly31 = parseNaturalLanguageReminder('Every month on the 31st at 9 AM remind me to pay rent', { nowMs: baseNoonIst });
  assert.equal(monthly31.reminderData.type, 'MONTHLY');
  assert.equal(monthly31.reminderData.startDate, '2026-12-31');
  const enabledMonthly = { ...monthly31.reminderData, enabled: true };
  const janEpoch = computeNextRunEpochMs(enabledMonthly, Date.parse('2026-12-31T04:00:00.000Z'), { allowCurrentMinute: false });
  assert.equal(new Date(janEpoch).toISOString(), '2027-01-31T03:30:00.000Z');
  const febEpoch = computeNextRunEpochMs(enabledMonthly, Date.parse('2027-01-31T04:00:00.000Z'), { allowCurrentMinute: false });
  assert.equal(new Date(febEpoch).toISOString(), '2027-02-28T03:30:00.000Z');
  const marEpoch = computeNextRunEpochMs(enabledMonthly, Date.parse('2027-02-28T04:00:00.000Z'), { allowCurrentMinute: false });
  assert.equal(new Date(marEpoch).toISOString(), '2027-03-31T03:30:00.000Z');

  // 7. Ambiguity, Missing info, Invalid dates, Past time
  const ambig = parseNaturalLanguageReminder('Remind me today at 5 to call mom', { nowMs: baseNoonIst });
  assert.equal(ambig.intentType, 'NEEDS_CLARIFICATION');
  assert.equal(ambig.clarificationType, 'AMBIGUOUS_AM_PM');
  assert.match(ambig.reply, /5 AM or 5 PM/);

  const missing = parseNaturalLanguageReminder('Remind me to call my friend', { nowMs: baseNoonIst });
  assert.equal(missing.intentType, 'NEEDS_CLARIFICATION');

  const feb30 = parseNaturalLanguageReminder('Remind me on February 30 at 9 AM to test', { nowMs: baseNoonIst });
  assert.equal(feb30.intentType, 'REJECTED');
  assert.equal(feb30.reason, 'INVALID_DATE');

  const pastToday = parseNaturalLanguageReminder('Remind me today at 10 AM to test', { nowMs: baseEveningIst });
  assert.equal(pastToday.intentType, 'REJECTED');
  assert.equal(pastToday.reason, 'PAST_TIME');

  // 8. Water daily vs hydration interval distinction
  const dailyWater = parseNaturalLanguageReminder('Remind me to drink water every day at 8 AM', { nowMs: baseNoonIst });
  assert.equal(dailyWater.intentType, 'CREATE_RECURRING_REMINDER');
  assert.equal(dailyWater.reminderData.type, 'DAILY');
  assert.equal(dailyWater.reminderData.startTime, '08:00');
  assert.equal(dailyWater.reminderData.reminderCategory, 'WATER');

  const hourlyWater = parseNaturalLanguageReminder('Remind me to drink water every hour', { nowMs: baseNoonIst });
  assert.equal(hourlyWater.intentType, 'CONFIGURE_HYDRATION');
  assert.deepEqual(hourlyWater.hydrationPatch, { waterReminderEnabled: true, waterIntervalMinutes: 60 });

  // 9. Confirmation false-positive immunity on unrelated chat
  assert.equal(parseConfirmationTurn('What time is it?'), null);
  assert.equal(parseConfirmationTurn('How are you doing today?'), null);
  assert.equal(parseConfirmationTurn('Wake up CHITTI'), null);
  assert.equal(parseConfirmationTurn('Cancel my 5 PM reminder'), null);
  assert.deepEqual(parseConfirmationTurn('Yes'), { action: 'CONFIRM' });
  assert.deepEqual(parseConfirmationTurn('Cancel'), { action: 'CANCEL' });

  // 10. Gemini prompt-injection / invalid schema rejection
  const evilRecurrence = validateGeminiReminderIntent(
    {
      intentType: 'CREATE_RECURRING_REMINDER',
      type: 'EVERY_SECOND',
      title: 'Hack',
      startDate: '2026-12-21',
      startTime: '09:00'
    },
    { deviceId: 'CHITTI_001', nowMs: baseNoonIst }
  );
  assert.equal(evilRecurrence.intentType, 'REJECTED');
  assert.equal(evilRecurrence.reason, 'UNSUPPORTED_RECURRENCE');

  const spoofedValid = validateGeminiReminderIntent(
    {
      intentType: 'CREATE_REMINDER',
      deviceId: 'CHITTI_999', // must be ignored!
      waterCount: 99,
      type: 'ONE_TIME',
      title: "Drop table; \u0007 Submit\nreport",
      startDate: '2026-12-21',
      startTime: '11:00'
    },
    { deviceId: 'CHITTI_001', nowMs: baseNoonIst }
  );
  assert.equal(spoofedValid.intentType, 'CREATE_REMINDER');
  assert.equal(spoofedValid.reminderData.deviceId, undefined);
  assert.ok(spoofedValid.reminderData.dedupeKey.startsWith('ai_rem_'));
});

test('Stage 7.5 Confirmation, Clarification, Edit, Expiry, Queue Cap, DB Failure & Unrelated Chat (JsonStorage)', async () => {
  let mockCalls = 0;
  const aiClientFactory = () => ({
    models: {
      async generateContent() {
        mockCalls += 1;
        return {
          text: JSON.stringify({
            reply: 'Doing great! Ready whenever you are.',
            detectedLanguage: 'ENGLISH',
            responseLanguage: 'ENGLISH',
            actionType: 'NONE',
            explicitAction: false,
            emotion: 'HAPPY',
            moodHint: 'CARING',
            shouldExpressEmotion: false,
            recommendedPage: 'NONE'
          })
        };
      }
    }
  });

  const ctx = await startStage75Server({ pendingIntentTtlMs: 1000, aiClientFactory });
  try {
    // 1. Ambiguous time -> Clarification -> Follow-up "5 PM" -> Proposal (NO DB write yet!)
    const ambigRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Remind me today at 5 to call mom', sessionId: 's75-a' }
    });
    assert.equal(ambigRes.status, 200);
    assert.equal(ambigRes.data.reminderAction.status, 'NEEDS_CLARIFICATION');
    assert.match(ambigRes.data.reply, /5 AM or 5 PM/);
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 0);

    const clarifyRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: '5 PM', sessionId: 's75-a' }
    });
    assert.equal(clarifyRes.status, 200);
    assert.equal(clarifyRes.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    assert.equal(clarifyRes.data.reminderAction.proposal.startTime, '17:00');
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 0);

    // 2. Unrelated chat message MUST NOT trigger confirmation!
    const unrelatedRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'What time is it?', sessionId: 's75-a' }
    });
    assert.equal(unrelatedRes.status, 200);
    assert.equal(unrelatedRes.data.reminderAction, undefined);
    assert.equal(mockCalls, 1);
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 0);

    // 3. Edit time & edit title before confirmation
    const editTimeRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Change time to 6:30 PM', sessionId: 's75-a' }
    });
    assert.equal(editTimeRes.status, 200);
    assert.equal(editTimeRes.data.reminderAction.proposal.startTime, '18:30');

    const editTitleRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Change title to Call dad', sessionId: 's75-a' }
    });
    assert.equal(editTitleRes.status, 200);
    assert.equal(editTitleRes.data.reminderAction.proposal.title, 'Call dad');
    const pendingId = editTitleRes.data.reminderAction.pendingIntentId;
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 0);

    // 4. Cross-device confirmation rejected with 403
    const crossDevRes = await ctx.req('POST', '/api/ai/reminders/confirm', {
      headers: ctx.dashHeaders,
      body: { deviceId: 'CHITTI_OTHER', pendingIntentId: pendingId, sessionId: 's75-a' }
    });
    assert.equal(crossDevRes.status, 403);
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 0);

    // 5. Confirm via chat "Yes" -> persists exactly 1 reminder
    const confirmRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-a' }
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.reminderAction.status, 'CONFIRMED');
    assert.equal(confirmRes.data.reminderAction.reminder.title, 'Call dad');
    assert.equal(confirmRes.data.reminderAction.reminder.startTime, '18:30');
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 1);

    // 6. Duplicate confirm on same pendingIntentId prevents duplicate DB row
    const dupConfirm = await ctx.req('POST', '/api/ai/reminders/confirm', {
      headers: ctx.dashHeaders,
      body: { pendingIntentId: pendingId, sessionId: 's75-a' }
    });
    assert.equal(dupConfirm.status, 200);
    assert.equal(dupConfirm.data.reminderAction.deduplicated, true);
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 1);

    // 7. Re-proposing exact same reminder ("Call dad" 18:30 today) & confirming catches dedupeKey
    const rePropose = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Remind me today at 6:30 PM to Call dad', sessionId: 's75-dup' }
    });
    assert.equal(rePropose.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    const reConfirm = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Confirm', sessionId: 's75-dup' }
    });
    assert.equal(reConfirm.data.reminderAction.deduplicated, true);
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 1);

    // 8. Cancellation "No" discards cleanly
    const propCancel = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Tomorrow at 10 AM remind me to buy milk', sessionId: 's75-c' }
    });
    assert.equal(propCancel.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    const cancelRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'No', sessionId: 's75-c' }
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.reminderAction.status, 'CANCELLED');
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 1);

    // 9. Expiry prevents stale "Yes" from creating reminder
    await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Tomorrow at 11 AM remind me to stretch', sessionId: 's75-exp' }
    });
    ctx.clockRef.nowMs += 2000; // exceeds 1000ms TTL
    const expConfirm = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-exp' }
    });
    assert.equal(expConfirm.status, 200);
    assert.equal(expConfirm.data.reminderAction.status, 'EXPIRED');
    assert.equal((await ctx.storage.getReminders('CHITTI_001')).length, 1);

    // 10. Queue full (8 active QUEUED/DISPLAYED reminders) preserves pending intent!
    for (let i = 1; i <= 8; i += 1) {
      await ctx.storage.createPersistentReminder('CHITTI_001', {
        title: `Active Q${i}`,
        message: `Queue item ${i}`,
        type: 'CUSTOM',
        startDate: '2026-12-20',
        startTime: '12:00',
        displayState: i === 1 ? 'DISPLAYED' : 'QUEUED'
      });
    }
    const qProp = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Tomorrow at 4 PM remind me to check logs', sessionId: 's75-qfull' }
    });
    const qConfirm = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-qfull' }
    });
    assert.equal(qConfirm.status, 200);
    assert.equal(qConfirm.data.reminderAction.status, 'QUEUE_FULL');
    assert.equal(qConfirm.data.reminderAction.preserved, true);
    assert.equal(qConfirm.data.reminderAction.pendingIntentId, qProp.data.reminderAction.pendingIntentId);
  } finally {
    await ctx.stop();
  }
});

test('Stage 7.5 Conversational Management, Hydration Config & Supabase Error Resilience (SupabaseStorageService)', async () => {
  const supabase = createSupabaseStub();
  const storage = new SupabaseStorageService({
    url: 'https://stub.supabase.co',
    serviceRoleKey: 'stub-role-key',
    client: supabase,
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  });

  const aiClientFactory = () => ({
    models: {
      async generateContent({ contents }) {
        const lastMsg = String(contents?.[contents.length - 1]?.parts?.[0]?.text || '');
        if (/Naalaiku/i.test(lastMsg)) {
          return {
            text: JSON.stringify({
              reply: 'I can remind you tomorrow at 9 AM to submit the report!',
              detectedLanguage: 'TANGLISH',
              responseLanguage: 'TANGLISH',
              actionType: 'NONE',
              explicitAction: false,
              emotion: 'CARING',
              moodHint: 'CARING',
              shouldExpressEmotion: false,
              recommendedPage: 'NONE',
              reminderIntent: {
                intentType: 'CREATE_REMINDER',
                deviceId: 'EVIL_DEVICE',
                title: 'Submit Tanglish report',
                type: 'ONE_TIME',
                startDate: '2026-12-21',
                startTime: '09:00'
              }
            })
          };
        }
        return {
          text: JSON.stringify({
            reply: 'Okay!',
            detectedLanguage: 'ENGLISH',
            responseLanguage: 'ENGLISH',
            actionType: 'NONE',
            explicitAction: false,
            emotion: 'NEUTRAL',
            moodHint: 'CALM',
            shouldExpressEmotion: false,
            recommendedPage: 'NONE'
          })
        };
      }
    }
  });

  const ctx = await startStage75Server({ storage, aiClientFactory });
  try {
    // 1. Seed initial hydration intake (5 glasses today) -> MUST NEVER be overwritten by AI hydration config!
    await ctx.req('POST', '/api/hydration/intake', {
      headers: ctx.dashHeaders,
      body: { waterCount: 5, waterDate: '2026-12-20' }
    });

    // 2. Hydration config via AI ("Set my water goal to 10 glasses")
    const goalProp = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Set my water goal to 10 glasses', sessionId: 's75-hyd' }
    });
    assert.equal(goalProp.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    const goalConf = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-hyd' }
    });
    assert.equal(goalConf.status, 200);
    assert.equal(goalConf.data.reminderAction.status, 'CONFIRMED');
    assert.equal(goalConf.data.reminderAction.hydration.config.waterGoal, 10);
    assert.equal(goalConf.data.reminderAction.hydration.intake.waterCount, 5); // preserved!

    // 3. Water interval & stop via AI
    await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Remind me to drink water every hour', sessionId: 's75-hyd2' }
    });
    const intConf = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Schedule it', sessionId: 's75-hyd2' }
    });
    assert.equal(intConf.data.reminderAction.hydration.config.waterIntervalMinutes, 60);
    assert.equal(intConf.data.reminderAction.hydration.config.waterReminderEnabled, true);
    assert.equal(intConf.data.reminderAction.hydration.intake.waterCount, 5);

    // 4. Water daily clock reminder vs hydration config
    await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Remind me to drink water every day at 8 AM', sessionId: 's75-wclock' }
    });
    const wcConf = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-wclock' }
    });
    assert.equal(wcConf.data.reminderAction.intentType, 'CREATE_RECURRING_REMINDER');
    assert.equal(wcConf.data.reminderAction.reminder.type, 'DAILY');
    assert.equal(wcConf.data.reminderAction.reminder.startTime, '08:00');
    assert.equal(wcConf.data.reminderAction.reminder.reminderCategory, 'WATER');

    // 5. Gemini Tanglish reminderIntent goes through confirmation & strips spoofed deviceId
    const tanProp = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Naalaiku 9 AM report submit panna remind pannu', sessionId: 's75-tan' }
    });
    assert.equal(tanProp.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    assert.equal(tanProp.data.reminderAction.proposal.title, 'Submit Tanglish report');
    const tanConf = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Confirm', sessionId: 's75-tan' }
    });
    assert.equal(tanConf.data.reminderAction.reminder.deviceId, 'CHITTI_001');

    // 6. Seed Team Meeting (DAILY 15:00) + Two Dentist reminders to test LIST / UPDATE / DISAMBIGUATE / CANCEL / SNOOZE
    await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Every day at 3 PM remind me about team meeting', sessionId: 's75-tm' }
    });
    await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-tm' }
    });

    const listRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Show my reminders', sessionId: 's75-mgmt' }
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.reminderAction.status, 'LISTED');
    assert.ok(listRes.data.reminderAction.reminders.some((r) => /Team meeting/i.test(r.title)));

    // Update recurring reminder preserves DAILY recurrence
    const updRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Move my team meeting reminder to 4 PM', sessionId: 's75-mgmt' }
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.data.reminderAction.status, 'UPDATED_REMINDER');
    assert.equal(updRes.data.reminderAction.reminder.startTime, '16:00');
    assert.equal(updRes.data.reminderAction.reminder.type, 'DAILY');

    // Disambiguation when multiple match cancel
    await storage.createPersistentReminder('CHITTI_001', {
      title: 'Take medicine',
      message: 'Morning pill',
      type: 'ONE_TIME',
      startDate: '2026-12-21',
      startTime: '08:00',
      displayState: 'DISPLAYED'
    });
    await storage.createPersistentReminder('CHITTI_001', {
      title: 'Take medicine',
      message: 'Evening pill',
      type: 'ONE_TIME',
      startDate: '2026-12-21',
      startTime: '20:00',
      displayState: 'IDLE'
    });

    const ambCancel = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Cancel my medicine reminder', sessionId: 's75-mgmt' }
    });
    assert.equal(ambCancel.data.reminderAction.status, 'DISAMBIGUATION_REQUIRED');
    assert.equal(ambCancel.data.reminderAction.candidates.length, 2);

    // Snooze DISPLAYED reminder via chat
    const snoozeRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Snooze my reminder for 15 minutes', sessionId: 's75-mgmt' }
    });
    assert.equal(snoozeRes.status, 200);
    assert.equal(snoozeRes.data.reminderAction.status, 'SNOOZED_REMINDER');
    assert.equal(snoozeRes.data.reminderAction.reminder.displayState, 'SNOOZED');

    // Cancel specific unique reminder by title + time
    const uniqueCancel = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Cancel my 4 PM team meeting reminder', sessionId: 's75-mgmt' }
    });
    assert.equal(uniqueCancel.status, 200);
    assert.equal(uniqueCancel.data.reminderAction.status, 'CANCELLED_REMINDER');

    // 7. Database failure on confirm returns honest error without claiming success
    const dbProp = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Tomorrow at 5 PM remind me to backup drive', sessionId: 's75-dbfail' }
    });
    assert.equal(dbProp.data.reminderAction.status, 'CONFIRMATION_REQUIRED');
    supabase.failNextReminderWriteOnce();
    const dbFailConf = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Yes', sessionId: 's75-dbfail' }
    });
    assert.equal(dbFailConf.status, 200);
    assert.equal(dbFailConf.data.reminderAction.status, 'SAVE_FAILED');
    assert.match(dbFailConf.data.reply, /couldn't save that reminder right now/i);
    assert.equal(dbFailConf.data.reminderAction.preserved, true);
  } finally {
    await ctx.stop();
  }
});
