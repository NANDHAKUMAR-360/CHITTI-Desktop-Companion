const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { createGeminiService, sanitizeEmotionOutput, parseModelOutput } = require('../src/services/geminiService');

const TEST_DEVICE_TOKEN = 'test-stage61-device-token-12345';
const TEST_PASSCODE = 'stage61-pass-999';
const FAKE_GEMINI_KEY = 'fake-gemini-key-should-never-leak-987654';

async function startAiServer(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-ai-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage, geminiService } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile,
    geminiApiKey: overrides.geminiApiKey !== undefined ? overrides.geminiApiKey : FAKE_GEMINI_KEY,
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: overrides.geminiTimeoutMs || 300,
    geminiRateLimitMax: overrides.geminiRateLimitMax || 20,
    geminiRateLimitWindowMs: overrides.geminiRateLimitWindowMs || 60000,
    aiClientFactory: overrides.aiClientFactory
  });

  await storage.init();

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

  return { req, login, geminiService, close };
}

test('Stage 6.1: Gemini service initialization and status reporting never expose API key', () => {
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const unconfigured = createGeminiService({
    config: { geminiApiKey: '', geminiModel: 'gemini-2.5-flash', geminiTimeoutMs: 15000, geminiMaxHistoryTurns: 12 },
    logger
  });
  assert.equal(unconfigured.isConfigured(), false);
  assert.equal(unconfigured.getStatus().configured, false);
  assert.equal(JSON.stringify(unconfigured.getStatus()).includes(FAKE_GEMINI_KEY), false);

  const configured = createGeminiService({
    config: { geminiApiKey: FAKE_GEMINI_KEY, geminiModel: 'gemini-2.5-flash', geminiTimeoutMs: 15000, geminiMaxHistoryTurns: 12 },
    logger
  });
  assert.equal(configured.isConfigured(), true);
  assert.equal(configured.getStatus().model, 'gemini-2.5-flash');
  assert.equal(JSON.stringify(configured.getStatus()).includes(FAKE_GEMINI_KEY), false);
});

test('Stage 6.1: Successful AI chat, conversational history, and safe opt-in emotion dispatch', async () => {
  const recordedCalls = [];
  const srv = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent(args) {
          recordedCalls.push(args);
          const lastUserText = args.contents[args.contents.length - 1].parts[0].text;
          if (lastUserText.includes('Hello')) {
            return {
              text: JSON.stringify({
                reply: 'Hello! I am CHITTI, glad to see you!',
                emotion: 'HAPPY',
                shouldExpressEmotion: true
              })
            };
          }
          return {
            text: JSON.stringify({
              reply: 'Earlier you said Hello!',
              emotion: 'CURIOUS',
              shouldExpressEmotion: false
            })
          };
        }
      }
    })
  });

  try {
    // Unauthenticated access rejected
    const unauth = await srv.req('POST', '/api/ai/chat', { body: { message: 'Hello CHITTI' } });
    assert.equal(unauth.status, 401);

    const token = await srv.login();
    const dashHeaders = { Authorization: `Bearer ${token}` };

    // Bring simulated ESP32 online
    await srv.req('POST', '/api/device/heartbeat', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: { deviceId: 'CHITTI_001', emotion: 'NEUTRAL', sleeping: false, wifiConnected: true }
    });

    // Turn 1: dispatchEmotion defaults to false -> no automatic ESP32 command
    const r1 = await srv.req('POST', '/api/ai/chat', {
      headers: dashHeaders,
      body: { message: 'Hello CHITTI', sessionId: 'sess-alpha' }
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.ok, true);
    assert.equal(r1.data.emotion, 'HAPPY');
    assert.equal(r1.data.commandDispatched, false);

    // Turn 2: verifies session history context was preserved cleanly
    const r2 = await srv.req('POST', '/api/ai/chat', {
      headers: dashHeaders,
      body: { message: 'What did I just say?', sessionId: 'sess-alpha', dispatchEmotion: true }
    });
    assert.equal(r2.status, 200);
    assert.equal(recordedCalls[1].contents.length, 3); // user1, model1, user2
    assert.equal(r2.data.commandDispatched, false); // shouldExpressEmotion was false

    // Turn 3: opt-in dispatchEmotion + shouldExpressEmotion=true dispatches valid EMOTION
    const r3 = await srv.req('POST', '/api/ai/chat', {
      headers: dashHeaders,
      body: { message: 'Hello again!', sessionId: 'sess-beta', dispatchEmotion: true }
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.data.commandDispatched, true);
    assert.equal(r3.data.command.type, 'EMOTION');
    assert.equal(r3.data.command.payload.emotion, 'HAPPY');

    assert.equal(JSON.stringify(r3.data).includes(FAKE_GEMINI_KEY), false);
  } finally {
    await srv.close();
  }
});

test('Stage 6.1: Handles missing API key, invalid requests, timeout, SDK rate limit, route rate limit, upstream error & invalid emotions', async () => {
  // 1. Missing API key -> 503 AI_NOT_CONFIGURED
  const srvNoKey = await startAiServer({ geminiApiKey: '' });
  try {
    const token = await srvNoKey.login();
    const res = await srvNoKey.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Hi CHITTI' }
    });
    assert.equal(res.status, 503);
    assert.equal(res.data.error.code, 'AI_NOT_CONFIGURED');
  } finally {
    await srvNoKey.close();
  }

  // 2. Invalid requests -> 400
  const srvBad = await startAiServer({
    aiClientFactory: () => ({ models: { async generateContent() { return { text: '{}' }; } } })
  });
  try {
    const token = await srvBad.login();
    const dashHeaders = { Authorization: `Bearer ${token}` };

    for (const badBody of [
      {},
      { message: '   ' },
      { message: 123 },
      { message: 'a'.repeat(1001) },
      { message: 'Hello', sessionId: 'bad/session!id' }
    ]) {
      const r = await srvBad.req('POST', '/api/ai/chat', { headers: dashHeaders, body: badBody });
      assert.equal(r.status, 400);
    }
  } finally {
    await srvBad.close();
  }

  // 3. API timeout -> 504 AI_TIMEOUT
  const srvTimeout = await startAiServer({
    geminiTimeoutMs: 120,
    aiClientFactory: () => ({
      models: {
        generateContent() {
          return new Promise(() => {}); // never resolves
        }
      }
    })
  });
  try {
    const token = await srvTimeout.login();
    const r = await srvTimeout.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Slow question' }
    });
    assert.equal(r.status, 504);
    assert.equal(r.data.error.code, 'AI_TIMEOUT');
  } finally {
    await srvTimeout.close();
  }

  // 4. Upstream SDK 429 rate limit -> 429 AI_RATE_LIMITED
  const srvRate = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          const err = new Error('RESOURCE_EXHAUSTED');
          err.status = 429;
          throw err;
        }
      }
    })
  });
  try {
    const token = await srvRate.login();
    const r = await srvRate.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Rate limited' }
    });
    assert.equal(r.status, 429);
    assert.equal(r.data.error.code, 'AI_RATE_LIMITED');
  } finally {
    await srvRate.close();
  }

  // 5. Upstream SDK generic failure -> 502 without leaking key
  const srvFail = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          throw new Error(`Upstream crash containing ${FAKE_GEMINI_KEY}`);
        }
      }
    })
  });
  try {
    const token = await srvFail.login();
    const r = await srvFail.req('POST', '/api/ai/chat', {
      headers: { Authorization: `Bearer ${token}` },
      body: { message: 'Crash check' }
    });
    assert.equal(r.status, 502);
    assert.equal(r.data.error.code, 'AI_UPSTREAM_ERROR');
    assert.equal(JSON.stringify(r.data).includes(FAKE_GEMINI_KEY), false);
  } finally {
    await srvFail.close();
  }

  // 6. Invalid emotion from model -> clamped to NEUTRAL & never dispatches command
  const badEmo = sanitizeEmotionOutput('REBOOT_SYSTEM', true);
  assert.equal(badEmo.emotion, 'NEUTRAL');
  assert.equal(badEmo.shouldExpressEmotion, false);

  const parsedInvalid = parseModelOutput(JSON.stringify({
    reply: 'Checking response',
    emotion: 'INVALID_EMOTION',
    shouldExpressEmotion: true
  }));
  assert.equal(parsedInvalid.emotion, 'NEUTRAL');
  assert.equal(parsedInvalid.shouldExpressEmotion, false);

  // 7. Endpoint sliding-window rate limiter -> 429 RATE_LIMITED
  const srvLimiter = await startAiServer({
    geminiRateLimitMax: 2,
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: JSON.stringify({ reply: 'ok', emotion: 'NEUTRAL', shouldExpressEmotion: false }) };
        }
      }
    })
  });
  try {
    const token = await srvLimiter.login();
    const h = { Authorization: `Bearer ${token}` };
    assert.equal((await srvLimiter.req('POST', '/api/ai/chat', { headers: h, body: { message: '1' } })).status, 200);
    assert.equal((await srvLimiter.req('POST', '/api/ai/chat', { headers: h, body: { message: '2' } })).status, 200);
    const blocked = await srvLimiter.req('POST', '/api/ai/chat', { headers: h, body: { message: '3' } });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.data.error.code, 'RATE_LIMITED');
  } finally {
    await srvLimiter.close();
  }
});

test('Stage 6.3 Phase 2: Emotion engine mapping, cooldown deduplication, live context injection, and OLED page dispatch', async () => {
  const { createEmotionEngine } = require('../src/services/emotionEngine');
  const engine = createEmotionEngine({ sameEmotionCooldownMs: 10000, minDispatchGapMs: 1000 });

  // Maps SHY -> LOVE on online awake device
  const shyEval = engine.evaluate({
    deviceId: 'CHITTI_001',
    userMessage: 'I love you CHITTI!',
    aiResult: { emotion: 'CURIOUS', moodHint: 'SHY', shouldExpressEmotion: true, recommendedPage: 'NONE' },
    device: { online: true, status: { emotion: 'NEUTRAL', sleeping: false } },
    dispatchOptIn: true,
    nowMs: 100000
  });
  assert.equal(shyEval.emotion, 'LOVE');
  assert.equal(shyEval.mappedFrom, 'SHY');
  assert.equal(shyEval.shouldDispatchEmotion, true);
  engine.recordDispatched('CHITTI_001', { emotion: 'LOVE', nowMs: 100000 });

  // Duplicate LOVE within cooldown is deduplicated cleanly
  const dupEval = engine.evaluate({
    deviceId: 'CHITTI_001',
    userMessage: 'You are sweet',
    aiResult: { emotion: 'LOVE', moodHint: 'AFFECTIONATE', shouldExpressEmotion: true, recommendedPage: 'NONE' },
    device: { online: true, status: { emotion: 'LOVE', sleeping: false } },
    dispatchOptIn: true,
    nowMs: 103000
  });
  assert.equal(dupEval.shouldDispatchEmotion, false);
  assert.equal(dupEval.deduplicated, true);

  // End-to-end controller injects live weather/calendar context & dispatches CLOCK page on time query
  const capturedCalls = [];
  const srv = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent(args) {
          capturedCalls.push(args);
          return {
            text: JSON.stringify({
              reply: 'It is sunny at 29.5 C and your assignment is scheduled!',
              emotion: 'HAPPY',
              moodHint: 'CARING',
              shouldExpressEmotion: true,
              recommendedPage: 'WEATHER'
            })
          };
        }
      }
    })
  });

  try {
    const token = await srv.login();
    const h = { Authorization: `Bearer ${token}` };

    await srv.req('POST', '/api/device/heartbeat', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 29.5,
        wxHumidity: 58,
        wxCode: 0,
        waterCount: 3,
        waterGoal: 8
      }
    });

    await srv.req('POST', '/api/calendar/events', {
      headers: h,
      body: {
        deviceId: 'CHITTI_001',
        title: 'AI Lab Demo',
        type: 'PERSONAL',
        date: '2026-12-17',
        time: '15:00'
      }
    });

    const chatRes = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: 'How is the weather?',
        sessionId: 'ctx-check',
        dispatchEmotion: true
      }
    });

    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.data.recommendedPage, 'WEATHER');
    assert.equal(chatRes.data.commandDispatched, true);
    assert.equal(chatRes.data.command.type, 'PAGE');
    assert.equal(chatRes.data.command.payload.page, 'WEATHER');

    const sysPrompt = capturedCalls[0].config.systemInstruction;
    assert.equal(sysPrompt.includes('[LIVE CONTEXT]'), true);
    assert.equal(sysPrompt.includes('29.5 C'), true);
    assert.equal(sysPrompt.includes('water=3/8'), true);
  } finally {
    await srv.close();
  }
});

test('Stage 6.3 Voice: POST /api/ai/transcribe validates audio, rejects unauthenticated calls, and transcribes ephemerally', async () => {
  const seenParts = [];
  const srv = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent(args) {
          seenParts.push(args.contents[0].parts);
          return {
            text: JSON.stringify({
              transcript: 'Hey CHITTI what is the weather today',
              detectedLanguage: 'en-IN'
            })
          };
        }
      }
    })
  });

  try {
    const unauth = await srv.req('POST', '/api/ai/transcribe', {
      body: { audioBase64: Buffer.from('test-audio').toString('base64'), mimeType: 'audio/webm' }
    });
    assert.equal(unauth.status, 401);

    const token = await srv.login();
    const h = { Authorization: `Bearer ${token}` };

    const badMime = await srv.req('POST', '/api/ai/transcribe', {
      headers: h,
      body: { audioBase64: Buffer.from('test-audio').toString('base64'), mimeType: 'text/plain' }
    });
    assert.equal(badMime.status, 400);
    assert.equal(badMime.data.error.code, 'INVALID_AUDIO_FORMAT');

    const emptyAudio = await srv.req('POST', '/api/ai/transcribe', {
      headers: h,
      body: { audioBase64: '', mimeType: 'audio/webm' }
    });
    assert.equal(emptyAudio.status, 400);

    const validB64 = Buffer.from('mock-webm-opus-bytes').toString('base64');
    const okRes = await srv.req('POST', '/api/ai/transcribe', {
      headers: h,
      body: { audioBase64: validB64, mimeType: 'audio/webm;codecs=opus', language: 'en-IN' }
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.ok, true);
    assert.equal(okRes.data.transcript, 'Hey CHITTI what is the weather today');
    assert.equal(okRes.data.detectedLanguage, 'en-IN');
    assert.equal(seenParts[0][0].inlineData.mimeType, 'audio/webm');
    assert.equal(seenParts[0][0].inlineData.data, validB64);
  } finally {
    await srv.close();
  }
});

test('Stage 8.1: Unified GET /api/ai/context and smart route classification combine time, weather, device & calendar', async () => {
  const srv = await startAiServer({
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              reply: 'You have 1 event today and 1 active reminder!',
              detectedLanguage: 'ENGLISH',
              responseLanguage: 'ENGLISH',
              actionType: 'PAGE',
              explicitAction: true,
              emotion: 'CURIOUS',
              moodHint: 'CURIOUS',
              shouldExpressEmotion: true,
              recommendedPage: 'TODAY'
            })
          };
        }
      }
    })
  });

  try {
    const token = await srv.login();
    const h = { Authorization: `Bearer ${token}` };

    await srv.req('POST', '/api/device/heartbeat', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 27.4,
        wxCode: 0,
        wxHumidity: 60,
        waterCount: 4,
        waterGoal: 8
      }
    });

    await srv.req('POST', '/api/calendar/events', {
      headers: h,
      body: {
        deviceId: 'CHITTI_001',
        title: 'Stage 8 Review',
        type: 'PERSONAL',
        date: '2026-12-18',
        time: '10:00'
      }
    });

    const ctxRes = await srv.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: h });
    assert.equal(ctxRes.status, 200);
    assert.equal(ctxRes.data.ok, true);
    assert.equal(ctxRes.data.context.deviceOnline, true);
    assert.equal(ctxRes.data.context.emotion, 'HAPPY');
    assert.equal(ctxRes.data.context.weather.tempC, 27.4);
    assert.equal(ctxRes.data.context.water.count, 4);

    const chatRes = await srv.req('POST', '/api/ai/chat', {
      headers: h,
      body: {
        message: "What's special today in my calendar?",
        sessionId: 's81-ctx',
        executeActions: true
      }
    });
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.data.routeCategory, 'CALENDAR_REMINDER');
    assert.equal(chatRes.data.contextSummary.weather.tempC, 27.4);
    assert.equal(chatRes.data.command.type, 'PAGE');
    assert.equal(chatRes.data.command.payload.page, 'TODAY');
  } finally {
    await srv.close();
  }
});
