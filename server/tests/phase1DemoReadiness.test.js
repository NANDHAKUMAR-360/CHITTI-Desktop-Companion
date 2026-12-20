const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { detectMessageLanguage } = require('../src/ai/chittiLanguagePatterns');
const { createActionPlanner } = require('../src/services/actionPlanner');
const { createEmotionEngine, normalizeEmotionAlias } = require('../src/services/emotionEngine');
const { sanitizeEmotionOutput } = require('../src/services/geminiService');
const { buildCompanionContext } = require('../src/services/companionContext');
const { createScheduleService } = require('../src/services/scheduleService');
const { VALID_EMOTIONS } = require('../src/utils/validators');

const TEST_DEVICE_TOKEN = 'test-phase1-demo-token-12345';
const TEST_PASSCODE = 'demo-pass-2026';

async function startTestApp(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p1-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const ctx = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile,
    geminiApiKey: 'fake-gemini-key-phase1',
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: overrides.geminiTimeoutMs || 250,
    aiClientFactory: overrides.aiClientFactory
  });
  await ctx.storage.init();

  const server = await new Promise((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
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
    const data = await res.json();
    return { status: res.status, data };
  }

  async function login() {
    const res = await req('POST', '/api/auth/login', { body: { passcode: TEST_PASSCODE } });
    assert.equal(res.status, 200);
    return res.data.token;
  }

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { ...ctx, req, login, close };
}

test('Phase 1: Tanglish colloquial variants & mixed-language recognition avoid false English classification', () => {
  const tanglishSamples = [
    'Enna panra?',
    'Enna pandra?',
    'Enna pannitu irukka?',
    'Saaptiya?',
    'Saptiya da?',
    'Thoongitiya?',
    'Nee enga irukka?',
    'Enakku bore adikkuthu.',
    'Nalla irukiya?',
    'Enna aachu?'
  ];

  for (const sample of tanglishSamples) {
    assert.equal(
      detectMessageLanguage(sample),
      'TANGLISH',
      `Expected TANGLISH for: "${sample}"`
    );
  }

  assert.equal(
    detectMessageLanguage('Today class romba boring-ah irundhuchu da, evening konjam relax pannalam'),
    'MIXED'
  );
  assert.equal(detectMessageLanguage('Good morning, how is my schedule today?'), 'ENGLISH');
});

test('Phase 1: Hardware intent guards prevent isolated keywords (wake/sleep/rest/up) from triggering commands', () => {
  const planner = createActionPlanner();

  const nonCommandCases = [
    { msg: 'I wake up at 6', aiAction: 'WAKE', aiEmo: 'NEUTRAL' },
    { msg: 'I wake up early every day', aiAction: 'NONE', aiEmo: 'HAPPY' },
    { msg: 'I need rest', aiAction: 'SLEEP', aiEmo: 'SLEEPY' },
    { msg: 'I need some rest after work', aiAction: 'NONE', aiEmo: 'SLEEPY' },
    { msg: "I don't sleep well at night", aiAction: 'WAKE', aiEmo: 'SAD' },
    { msg: 'Last time enna aachu?', aiAction: 'NONE', aiEmo: 'CURIOUS' }
  ];

  for (const c of nonCommandCases) {
    const intent = planner.resolveActionIntent({
      userMessage: c.msg,
      aiResult: { actionType: c.aiAction, explicitAction: c.aiAction !== 'NONE', emotion: c.aiEmo, recommendedPage: 'NONE' }
    });
    assert.equal(intent.actionType, 'NONE', `Expected NONE on "${c.msg}", got ${intent.actionType}`);
    assert.equal(intent.explicitAction, false);
  }

  // "Don't sleep" must NEVER trigger SLEEP
  const dontSleep = planner.resolveActionIntent({
    userMessage: "Don't sleep",
    aiResult: { actionType: 'SLEEP', explicitAction: true, emotion: 'SLEEPY', recommendedPage: 'NONE' }
  });
  assert.notEqual(dontSleep.actionType, 'SLEEP');

  // Direct device-directed commands MUST still work
  const wakeDirect = planner.resolveActionIntent({
    userMessage: 'Wake up CHITTI',
    aiResult: { actionType: 'WAKE', explicitAction: true, emotion: 'HAPPY', recommendedPage: 'NONE' }
  });
  assert.equal(wakeDirect.actionType, 'WAKE');

  const sleepDirect = planner.resolveActionIntent({
    userMessage: 'Go to sleep CHITTI',
    aiResult: { actionType: 'SLEEP', explicitAction: true, emotion: 'SLEEPY', recommendedPage: 'NONE' }
  });
  assert.equal(sleepDirect.actionType, 'SLEEP');
});

test('Phase 1: Emotion mapping normalizes LAUGH -> HAPPY and guards negated negative keywords', () => {
  assert.deepEqual(sanitizeEmotionOutput('LAUGH', true), {
    emotion: 'HAPPY',
    shouldExpressEmotion: true
  });
  assert.equal(normalizeEmotionAlias('LAUGHING'), 'HAPPY');
  assert.equal(normalizeEmotionAlias('SLEEP'), 'SLEEPY');
  assert.equal(VALID_EMOTIONS.includes(normalizeEmotionAlias('LAUGH')), true);

  const engine = createEmotionEngine();
  const laughDecision = engine.evaluate({
    deviceId: 'CHITTI_001',
    userMessage: 'Haha that was hilarious!',
    aiResult: { emotion: 'NEUTRAL', moodHint: 'LAUGH', shouldExpressEmotion: true, recommendedPage: 'NONE' },
    device: { online: true, status: { emotion: 'NEUTRAL', sleeping: false } },
    dispatchOptIn: true,
    nowMs: 10000
  });
  assert.equal(laughDecision.emotion, 'HAPPY');
  assert.equal(laughDecision.shouldDispatchEmotion, true);

  // Negated negative phrase must NOT force SAD
  const notStressed = engine.evaluate({
    deviceId: 'CHITTI_001',
    userMessage: 'I am not stressed today, feeling fine',
    aiResult: { emotion: 'NEUTRAL', moodHint: 'CALM', shouldExpressEmotion: false, recommendedPage: 'NONE' },
    device: { online: true, status: { emotion: 'NEUTRAL', sleeping: false } },
    dispatchOptIn: true,
    nowMs: 20000
  });
  assert.equal(notStressed.emotion, 'NEUTRAL');
  assert.equal(notStressed.shouldDispatchEmotion, false);
});

test('Phase 1: Gemini timeout aborts SDK signal, 429 avoids retry amplification, and empty reply fails cleanly', async () => {
  let observedSignal = null;
  const srvTimeout = await startTestApp({
    geminiTimeoutMs: 120,
    aiClientFactory: () => ({
      models: {
        generateContent(args) {
          observedSignal = args.config.abortSignal;
          return new Promise(() => {});
        }
      }
    })
  });
  try {
    const token = await srvTimeout.login();
    const res = await srvTimeout.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Hello?' }
    });
    assert.equal(res.status, 504);
    assert.equal(res.data.error.code, 'AI_TIMEOUT');
    assert.equal(observedSignal?.aborted, true);
  } finally {
    await srvTimeout.close();
  }

  let rateCalls = 0;
  const srv429 = await startTestApp({
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          rateCalls += 1;
          const err = new Error('RESOURCE_EXHAUSTED: please retry in 12s');
          err.status = 429;
          throw err;
        }
      }
    })
  });
  try {
    const token = await srv429.login();
    const res = await srv429.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Hello again' }
    });
    assert.equal(res.status, 429);
    assert.equal(res.data.error.code, 'AI_RATE_LIMITED');
    assert.equal(rateCalls, 1);
    assert.equal(res.data.error.details.quotaExhausted, true);
    assert.equal(res.data.error.details.retryAfterSec, 12);
  } finally {
    await srv429.close();
  }

  const srvEmpty = await startTestApp({
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: JSON.stringify({ reply: '   ', emotion: 'HAPPY', shouldExpressEmotion: false }) };
        }
      }
    })
  });
  try {
    const token = await srvEmpty.login();
    const res = await srvEmpty.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Empty check' }
    });
    assert.equal(res.status, 502);
    assert.equal(res.data.error.code, 'AI_EMPTY_RESPONSE');
  } finally {
    await srvEmpty.close();
  }
});

test('Phase 1: Offline device context warns Gemini against stale telemetry and non-blocking activity logging succeeds', async () => {
  let capturedSystemPrompt = '';
  const srv = await startTestApp({
    aiClientFactory: () => ({
      models: {
        async generateContent(args) {
          capturedSystemPrompt = args.config.systemInstruction;
          return {
            text: JSON.stringify({
              reply: 'ESP32 offline-ah irukku da, aana naan inga pesa ready!',
              detectedLanguage: 'TANGLISH',
              responseLanguage: 'TANGLISH',
              actionType: 'NONE',
              explicitAction: false,
              emotion: 'CURIOUS',
              moodHint: 'CURIOUS',
              shouldExpressEmotion: false,
              recommendedPage: 'NONE'
            })
          };
        }
      }
    })
  });

  try {
    // Seed a queued command while device is offline
    const cmd = await srv.commandService.createCommand({
      deviceId: 'CHITTI_001',
      type: 'EMOTION',
      payload: { emotion: 'HAPPY', durationMs: 3500, priority: 2 }
    });

    // Build context for an offline device seen 30 minutes ago
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    const { summary, contextBlock } = await buildCompanionContext({
      deviceId: 'CHITTI_001',
      deviceService: {
        async getDeviceStatus() {
          return {
            deviceId: 'CHITTI_001',
            registered: true,
            online: false,
            lastSeenAt: new Date(thirtyMinAgo).toISOString(),
            statusAgeMs: 30 * 60 * 1000,
            status: {
              emotion: 'HAPPY',
              page: 'WEATHER',
              sleeping: true,
              weatherOK: true,
              wxTemp: 31.2,
              wxHumidity: 50,
              wxCode: 0,
              waterCount: 2,
              waterGoal: 8
            }
          };
        }
      },
      scheduleService: srv.scheduleService,
      commandService: srv.commandService,
      config: srv.config
    });

    assert.equal(summary.deviceOnline, false);
    assert.equal(summary.offlineDurationLabel, '30m');
    assert.equal(summary.weather.available, false);
    assert.equal(summary.weather.stale, true);
    assert.equal(summary.lastCommand.id, cmd.id);
    assert.equal(summary.lastCommand.status, 'PENDING');
    assert.equal(contextBlock.includes('OFFLINE ACCURACY GUARD'), true);
    assert.equal(contextBlock.includes('STALE/HISTORICAL'), true);
    assert.equal(contextBlock.includes('NOT live'), true);
    assert.equal(contextBlock.includes('Last Hardware Command: EMOTION(HAPPY) -> status=PENDING'), true);

    // Non-blocking activity tracking keeps AI response unblocked even if proactive DB fails later
    srv.proactiveService.recordUserActivity = async () => {
      throw new Error('Simulated background proactive DB error');
    };
    const token = await srv.login();
    const chatRes = await srv.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Enna panra?' }
    });
    assert.equal(chatRes.status, 200);
    assert.equal(capturedSystemPrompt.includes('Last Hardware Command'), true);

    // Command ACK lifecycle verification
    const syncDeliver = await srv.req('POST', '/api/device/sync', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(syncDeliver.status, 200);
    assert.equal(syncDeliver.data.commands[0].id, cmd.id);

    const deliveredLookup = await srv.req('GET', `/api/dashboard/commands/${cmd.id}?deviceId=CHITTI_001&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(deliveredLookup.data.command.status, 'DELIVERED');

    await srv.req('POST', '/api/device/sync', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: [cmd.id]
      }
    });

    const ackLookup = await srv.req('GET', `/api/dashboard/commands/${cmd.id}?deviceId=CHITTI_001&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(ackLookup.data.command.status, 'ACKNOWLEDGED');
  } finally {
    await srv.close();
  }
});

test('Phase 1: Calendar listEvents & listReminders reuse single device status lookup (avoid N+1 calls)', async () => {
  const events = [
    { id: 'ev-1', deviceId: 'CHITTI_001', title: 'E1', type: 'PERSONAL', date: '2026-12-21', time: '09:00', linkedReminderId: 'rem-1' },
    { id: 'ev-2', deviceId: 'CHITTI_001', title: 'E2', type: 'PERSONAL', date: '2026-12-22', time: '10:00', linkedReminderId: 'rem-2' },
    { id: 'ev-3', deviceId: 'CHITTI_001', title: 'E3', type: 'PERSONAL', date: '2026-12-23', time: '11:00', linkedReminderId: 'rem-3' }
  ];
  const reminders = [
    { id: 'rem-1', deviceId: 'CHITTI_001', title: 'R1', lastCommandId: 'cmd-1', nextRunAt: '2026-12-21T03:30:00Z' },
    { id: 'rem-2', deviceId: 'CHITTI_001', title: 'R2', lastCommandId: 'cmd-2', nextRunAt: '2026-12-22T04:30:00Z' },
    { id: 'rem-3', deviceId: 'CHITTI_001', title: 'R3', lastCommandId: null, nextRunAt: '2026-12-23T05:30:00Z' }
  ];

  let deviceStatusCalls = 0;
  const scheduleSvc = createScheduleService({
    storage: {
      async getEvents() { return events; },
      async getReminders() { return reminders; }
    },
    commandService: {
      async getCommandById(_dev, id) {
        return { id, status: id === 'cmd-1' ? 'ACKNOWLEDGED' : 'DELIVERED' };
      }
    },
    deviceService: {
      async getDeviceStatus() {
        deviceStatusCalls += 1;
        return { online: true };
      }
    },
    config: { defaultTimezone: 'Asia/Kolkata' },
    logger: { info() {}, warn() {}, error() {}, debug() {} }
  });

  const listedEvents = await scheduleSvc.listEvents('CHITTI_001');
  assert.equal(listedEvents.length, 3);
  assert.equal(listedEvents[0].syncStatus, 'ACKNOWLEDGED');
  assert.equal(listedEvents[1].syncStatus, 'DELIVERED');
  assert.equal(listedEvents[2].syncStatus, 'WAITING_FOR_DEVICE');
  assert.equal(deviceStatusCalls, 1);

  deviceStatusCalls = 0;
  const listedReminders = await scheduleSvc.listReminders('CHITTI_001');
  assert.equal(listedReminders.length, 3);
  assert.equal(deviceStatusCalls, 1);
});
