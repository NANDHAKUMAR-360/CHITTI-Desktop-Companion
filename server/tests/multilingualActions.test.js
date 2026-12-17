const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const patterns = require('../src/ai/chittiLanguagePatterns');
const { createActionPlanner } = require('../src/services/actionPlanner');

const TEST_DEVICE_TOKEN = 'test-multilingual-device-token-123';
const TEST_PASSCODE = 'multi-pass-456';

async function startTestServer(mockAiResponseFn) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-multi-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile,
    geminiApiKey: 'fake-key-for-multilingual-tests',
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: 500,
    aiClientFactory: () => ({
      models: {
        async generateContent(args) {
          return { text: JSON.stringify(await mockAiResponseFn(args)) };
        }
      }
    })
  });

  await storage.init();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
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
    return res.data.token;
  }

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { req, login, close };
}

test('Multilingual Registry: All 15 pattern categories exist and detect Tamil, English, Tanglish & Mixed', () => {
  const requiredCategories = [
    'TAMIL_PATTERNS',
    'ENGLISH_PATTERNS',
    'TANGLISH_PATTERNS',
    'MIXED_LANGUAGE_PATTERNS',
    'WAKE_PATTERNS',
    'SLEEP_PATTERNS',
    'EMOTION_PATTERNS',
    'PAGE_COMMAND_PATTERNS',
    'TIME_PATTERNS',
    'WEATHER_PATTERNS',
    'FRIENDLY_CONVERSATION_PATTERNS',
    'MOTIVATION_PATTERNS',
    'GREETING_PATTERNS',
    'GOODBYE_PATTERNS',
    'CORRECTION_AND_CLARIFICATION_PATTERNS'
  ];
  for (const key of requiredCategories) {
    assert.equal(Array.isArray(patterns[key]) && patterns[key].length > 0, true, `Missing ${key}`);
  }

  assert.equal(patterns.detectMessageLanguage('Wake up and open your eyes'), 'ENGLISH');
  assert.equal(patterns.detectMessageLanguage('கண்ணு தொறடா'), 'TAMIL');
  assert.equal(patterns.detectMessageLanguage('Dei wake up da'), 'TANGLISH');
  assert.equal(patterns.detectMessageLanguage('I am very tired today and college was stressful da, konjam motivate pannu'), 'MIXED');

  assert.equal(patterns.detectExplicitLanguagePreference('Please reply in Tamil'), 'TAMIL');
  assert.equal(patterns.detectExplicitLanguagePreference('Tanglish-la pesu'), 'TANGLISH');
});

test('Multilingual Action Matrix & Ambiguity Resolution: WAKE, SLEEP, HAPPY, ANGRY, CLOCK, WEATHER vs Conversation', () => {
  const planner = createActionPlanner();

  // WAKE equivalents in English, Tamil, Tanglish, Mixed
  for (const msg of [
    'Wake up',
    'Open your eyes',
    'Dei wake up da',
    'Kannu thorada',
    'kan thora',
    'கண்ணு தொறடா',
    'CHITTI, please kannu thorada',
    'Please wake up for me'
  ]) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'NEUTRAL', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'WAKE', `Failed WAKE on: ${msg}`);
    assert.equal(res.priorityTier, 1);
  }

  // SLEEP equivalents vs ambiguous questions / user tiredness
  for (const msg of ['Go to sleep', 'Thoongu', 'Poi thoongu da', 'Close your eyes', 'தூங்கு']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'SLEEPY', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'SLEEP', `Failed SLEEP on: ${msg}`);
    assert.equal(res.priorityTier, 2);
  }

  // Ambiguous: "Thoongalaya?" & "Enakku thookam varudhu" MUST NOT sleep the device
  for (const msg of ['Thoongalaya?', 'Innum thoongalaya?', 'Enakku thookam varudhu']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'CURIOUS', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'NONE', `False SLEEP on ambiguous phrase: ${msg}`);
  }

  // ANGRY & HAPPY explicit requests
  for (const msg of ['Get angry', 'Kovama iru', 'En mela kovama iru da', 'கோவமா இரு']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'NEUTRAL', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'EMOTION', `Failed ANGRY action on: ${msg}`);
    assert.equal(res.targetEmotion, 'ANGRY');
    assert.equal(res.priorityTier, 3);
  }

  for (const msg of ['Be happy', 'Santhoshama iru', 'Konjam happy-ah iru da', 'சிரிடா']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'NEUTRAL', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'EMOTION', `Failed HAPPY action on: ${msg}`);
    assert.equal(res.targetEmotion, 'HAPPY');
  }

  // CLOCK & WEATHER pages
  for (const msg of ['Show me the time', 'Time kaatu', 'Dei time enna?']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'CURIOUS', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'PAGE', `Failed CLOCK action on: ${msg}`);
    assert.equal(res.targetPage, 'CLOCK');
  }

  for (const msg of ['How is the weather?', 'Weather epdi irukku?', 'Mazhai varuma?']) {
    const res = planner.resolveActionIntent({
      userMessage: msg,
      aiResult: { actionType: 'NONE', explicitAction: false, emotion: 'CURIOUS', recommendedPage: 'NONE' }
    });
    assert.equal(res.actionType, 'PAGE', `Failed WEATHER action on: ${msg}`);
    assert.equal(res.targetPage, 'WEATHER');
  }
});

test('Nighttime WAKE override, ANGRY while sleeping, SLEEP reset, and separate Action vs Mood authorization', async () => {
  const srv = await startTestServer((args) => {
    const lastText = args.contents[args.contents.length - 1].parts[0].text;
    if (/wake|thora/i.test(lastText)) {
      return {
        reply: 'Kannu thorandhuten da! Ready!',
        detectedLanguage: 'TANGLISH',
        responseLanguage: 'TANGLISH',
        actionType: 'WAKE',
        explicitAction: true,
        emotion: 'HAPPY',
        moodHint: 'HAPPY',
        shouldExpressEmotion: true,
        recommendedPage: 'NONE'
      };
    }
    if (/angry|kovam/i.test(lastText)) {
      return {
        reply: 'Seri kovama pakkaren!',
        detectedLanguage: 'TANGLISH',
        responseLanguage: 'TANGLISH',
        actionType: 'EMOTION',
        explicitAction: true,
        emotion: 'ANGRY',
        moodHint: 'ANGRY',
        shouldExpressEmotion: true,
        recommendedPage: 'NONE'
      };
    }
    if (/sleep|thoongu/i.test(lastText)) {
      return {
        reply: 'Good night! Thoongaren.',
        detectedLanguage: 'TANGLISH',
        responseLanguage: 'TANGLISH',
        actionType: 'SLEEP',
        explicitAction: true,
        emotion: 'SLEEPY',
        moodHint: 'SLEEPY',
        shouldExpressEmotion: true,
        recommendedPage: 'NONE'
      };
    }
    return {
      reply: 'Nalla irukken da! Nee eppadi irukka?',
      detectedLanguage: 'TANGLISH',
      responseLanguage: 'TANGLISH',
      actionType: 'NONE',
      explicitAction: false,
      emotion: 'CURIOUS',
      moodHint: 'CURIOUS',
      shouldExpressEmotion: false,
      recommendedPage: 'NONE'
    };
  });

  try {
    const token = await srv.login();
    const h = { Authorization: `Bearer ${token}` };

    // Simulate ESP32 asleep during nightNow (e.g. 11:45 PM)
    await srv.req('POST', '/api/device/heartbeat', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        sleeping: true,
        nightNow: true,
        wifiConnected: true
      }
    });

    // 1. Mood Sync ON, Physical Actions OFF -> WAKE is NOT dispatched
    const deniedWake = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'Dei wake up da!',
        sessionId: 'night-test',
        executeActions: false,
        dispatchEmotion: true
      }
    });
    assert.equal(deniedWake.status, 200);
    assert.equal(deniedWake.data.actionIntent.actionType, 'WAKE');
    assert.equal(deniedWake.data.actionIntent.statusLabel, 'ACTION_AUTHORIZATION_OFF');
    assert.equal(deniedWake.data.physicalActionDispatched, false);

    // 2. Physical Actions ON during night sleep -> queues [WAKE, EMOTION: HAPPY (prio 3)]
    const nightWake = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'Kannu thorada',
        sessionId: 'night-test',
        executeActions: true,
        dispatchEmotion: false
      }
    });
    assert.equal(nightWake.status, 200);
    assert.equal(nightWake.data.physicalActionDispatched, true);
    assert.equal(nightWake.data.actionIntent.wakeOverrideActive, true);
    assert.equal(nightWake.data.commands.length, 2);
    assert.equal(nightWake.data.commands[0].type, 'WAKE');
    assert.equal(nightWake.data.commands[1].type, 'EMOTION');
    assert.equal(nightWake.data.commands[1].payload.emotion, 'HAPPY');
    assert.equal(nightWake.data.commands[1].payload.priority, 3);
    assert.equal(nightWake.data.commands[1].payload.wakeIfSleeping, true);

    // 3. Explicit ANGRY while awake or sleeping uses priority 3 & wakeIfSleeping=true
    const angryCmd = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'En mela kovama iru da',
        sessionId: 'night-test',
        executeActions: true,
        dispatchEmotion: false
      }
    });
    assert.equal(angryCmd.status, 200);
    assert.equal(angryCmd.data.physicalActionDispatched, true);
    assert.equal(angryCmd.data.command.type, 'EMOTION');
    assert.equal(angryCmd.data.command.payload.emotion, 'ANGRY');
    assert.equal(angryCmd.data.command.payload.priority, 3);
    assert.equal(angryCmd.data.command.payload.wakeIfSleeping, true);

    // 4. Casual conversation does NOT trigger hardware commands
    const casual = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'Eppadi irukka da?',
        sessionId: 'night-test',
        executeActions: true,
        dispatchEmotion: false
      }
    });
    assert.equal(casual.status, 200);
    assert.equal(casual.data.commandDispatched, false);

    // 5. Explicit SLEEP clears wakeOverride and dispatches SLEEP
    const sleepCmd = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'Poi thoongu da',
        sessionId: 'night-test',
        executeActions: true,
        dispatchEmotion: false
      }
    });
    assert.equal(sleepCmd.status, 200);
    assert.equal(sleepCmd.data.physicalActionDispatched, true);
    assert.equal(sleepCmd.data.command.type, 'SLEEP');
    assert.equal(sleepCmd.data.actionIntent.wakeOverrideActive, false);
  } finally {
    await srv.close();
  }
});
