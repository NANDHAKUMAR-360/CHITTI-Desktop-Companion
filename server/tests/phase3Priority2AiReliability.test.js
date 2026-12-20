const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createApp } = require('../src/app');
const { createGeminiService, parseModelOutput } = require('../src/services/geminiService');
const { buildCompanionContext } = require('../src/services/companionContext');

const silentLogger = {
  info() {},
  warn() {},
  error() {},
  debug() {}
};

function makeGeminiConfig(overrides = {}) {
  return {
    geminiApiKey: 'test-gemini-key-for-priority-2',
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: 2500,
    geminiMaxHistoryTurns: 12,
    ...overrides
  };
}

test('Phase 3 Priority 2 (parseModelOutput): Truncated JSON fails with 502 AI_MALFORMED_RESPONSE while valid JSON, plain text & empty preserve behavior', () => {
  // 1. Truncated JSON object -> 502 AI_MALFORMED_RESPONSE
  assert.throws(
    () => parseModelOutput('{"reply": "Hey buddy! How are you'),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE' && /malformed JSON/i.test(err.message)
  );

  // Truncated JSON array -> 502 AI_MALFORMED_RESPONSE
  assert.throws(
    () => parseModelOutput('[{"reply": "Half baked"'),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE' && /malformed JSON/i.test(err.message)
  );

  // Malformed JSON object with broken syntax -> 502 AI_MALFORMED_RESPONSE
  assert.throws(
    () => parseModelOutput('{reply: unquoted_broken}'),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE'
  );

  // 2. Valid JSON -> parsed cleanly with sanitized fields
  const valid = parseModelOutput(JSON.stringify({
    reply: 'All systems nominal!',
    emotion: 'HAPPY',
    moodHint: 'PLAYFUL',
    shouldExpressEmotion: true,
    actionType: 'NONE',
    explicitAction: false,
    recommendedPage: 'CLOCK',
    detectedLanguage: 'ENGLISH',
    responseLanguage: 'ENGLISH'
  }));
  assert.equal(valid.reply, 'All systems nominal!');
  assert.equal(valid.emotion, 'HAPPY');
  assert.equal(valid.moodHint, 'PLAYFUL');
  assert.equal(valid.shouldExpressEmotion, true);
  assert.equal(valid.recommendedPage, 'CLOCK');

  // 3. Legitimate plain-text fallback -> accepted safely
  const plain = parseModelOutput('Hey there, I am doing great today!');
  assert.equal(plain.reply, 'Hey there, I am doing great today!');
  assert.equal(plain.emotion, 'NEUTRAL');
  assert.equal(plain.shouldExpressEmotion, false);
  assert.equal(plain.actionType, 'NONE');

  // 4. Empty string & JSON with empty reply -> 502 AI_EMPTY_RESPONSE
  assert.throws(
    () => parseModelOutput('   '),
    (err) => err.statusCode === 502 && err.code === 'AI_EMPTY_RESPONSE'
  );
  assert.throws(
    () => parseModelOutput(JSON.stringify({ reply: '   ', emotion: 'HAPPY' })),
    (err) => err.statusCode === 502 && err.code === 'AI_EMPTY_RESPONSE'
  );
});

test('Phase 3 Priority 2 (geminiService.chat): Deduplicates identical concurrent calls per session without dropping failures or consecutive calls', async () => {
  let callCount = 0;
  let capturedCalls = [];
  let mode = 'deferred';
  let deferredResolvers = [];

  const service = createGeminiService({
    config: makeGeminiConfig(),
    logger: silentLogger,
    aiClientFactory: () => ({
      models: {
        generateContent(req) {
          callCount += 1;
          const idx = callCount;
          capturedCalls.push({ idx, contents: JSON.parse(JSON.stringify(req.contents)) });
          if (mode === 'deferred') {
            return new Promise((resolve, reject) => {
              deferredResolvers.push({ idx, req, resolve, reject });
            });
          }
          if (mode === 'immediate') {
            return Promise.resolve({
              text: JSON.stringify({
                reply: `Reply #${idx}`,
                emotion: 'HAPPY',
                shouldExpressEmotion: false,
                actionType: 'NONE',
                explicitAction: false
              })
            });
          }
          return Promise.reject(new Error('Invalid JSON state'));
        }
      }
    })
  });

  // A. Identical simultaneous requests (even with whitespace/case difference) -> ONE Gemini call
  const pA1 = service.chat({ message: 'Hey CHITTI how are you?', sessionId: 'sess-a' });
  const pA2 = service.chat({ message: '  hey   chitti   how are you? ', sessionId: 'sess-a' });
  assert.equal(callCount, 1);

  // B. Different session IDs -> independent Gemini calls
  const pB1 = service.chat({ message: 'Hey CHITTI how are you?', sessionId: 'sess-b' });
  assert.equal(callCount, 2);

  deferredResolvers[0].resolve({
    text: JSON.stringify({
      reply: 'Shared response for sess-a',
      emotion: 'HAPPY',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false
    })
  });
  deferredResolvers[1].resolve({
    text: JSON.stringify({
      reply: 'Independent response for sess-b',
      emotion: 'CALM',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false
    })
  });

  const [resA1, resA2, resB1] = await Promise.all([pA1, pA2, pB1]);
  assert.equal(resA1.reply, 'Shared response for sess-a');
  assert.equal(resA2.reply, 'Shared response for sess-a');
  assert.equal(resB1.reply, 'Independent response for sess-b');

  // D. Same message after completion -> new Gemini call (not cached indefinitely)
  mode = 'immediate';
  const resA3 = await service.chat({ message: 'Hey CHITTI how are you?', sessionId: 'sess-a' });
  assert.equal(callCount, 3);
  assert.equal(resA3.reply, 'Reply #3');

  // C. Failed generation (including malformed JSON) -> Map cleans up cleanly on next request
  mode = 'deferred';
  deferredResolvers = [];
  const pFail1 = service.chat({ message: 'Will fail malformed', sessionId: 'sess-c' });
  const pFail2 = service.chat({ message: 'Will fail malformed', sessionId: 'sess-c' });
  assert.equal(callCount, 4);
  deferredResolvers[0].resolve({ text: '{"reply": "truncated...' });

  await assert.rejects(pFail1, (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE');
  await assert.rejects(pFail2, (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE');

  // Subsequent identical prompt executes fresh Gemini call (not stuck on stale failure)
  mode = 'immediate';
  const resRecovered = await service.chat({ message: 'Will fail malformed', sessionId: 'sess-c' });
  assert.equal(callCount, 5);
  assert.equal(resRecovered.reply, 'Reply #5');

  // E. Concurrent different messages in the same session -> no history corruption
  mode = 'deferred';
  deferredResolvers = [];
  const pDiff1 = service.chat({ message: 'First concurrent question', sessionId: 'sess-e' });
  const pDiff2 = service.chat({ message: 'Second concurrent question', sessionId: 'sess-e' });
  assert.equal(callCount, 7);

  // Resolve out of order (second finishes before first)
  deferredResolvers[1].resolve({
    text: JSON.stringify({
      reply: 'Answer two',
      emotion: 'HAPPY',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false
    })
  });
  deferredResolvers[0].resolve({
    text: JSON.stringify({
      reply: 'Answer one',
      emotion: 'CURIOUS',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false
    })
  });

  const [rDiff1, rDiff2] = await Promise.all([pDiff1, pDiff2]);
  assert.equal(rDiff1.reply, 'Answer one');
  assert.equal(rDiff2.reply, 'Answer two');

  // Follow-up message must receive strictly alternating user -> model pairs (never interleaved user/user)
  mode = 'immediate';
  await service.chat({ message: 'Third turn', sessionId: 'sess-e' });
  const lastCallContents = capturedCalls[capturedCalls.length - 1].contents;
  assert.equal(lastCallContents.length, 5);
  assert.deepEqual(
    lastCallContents.map((c) => c.role),
    ['user', 'model', 'user', 'model', 'user']
  );
});

test('Phase 3 Priority 2 (companionContext.js): Marks scheduleUnavailable cleanly on DB failures without masking empty vs populated schedules', async () => {
  const fixedNow = new Date('2026-12-20T09:30:00Z'); // 15:00 Asia/Kolkata
  const baseDeviceService = {
    async getDeviceStatus(deviceId) {
      return {
        deviceId,
        registered: true,
        online: true,
        lastSeenAt: '2026-12-20T09:29:58.000Z',
        statusAgeMs: 2000,
        status: {
          emotion: 'HAPPY',
          page: 'FACE',
          sleeping: false,
          nightNow: false,
          waterCount: 3,
          waterGoal: 8,
          weatherOK: true,
          wxTemp: 28.4,
          wxCode: 0,
          wxHumidity: 62
        }
      };
    }
  };
  const baseCommandService = {
    async getRecentCommands() {
      return [{ id: 'cmd-1', type: 'EMOTION', payload: { emotion: 'HAPPY' }, status: 'ACKNOWLEDGED', createdAt: '2026-12-20T09:20:00.000Z' }];
    },
    async getPendingCommands() {
      return [];
    }
  };
  const baseConfig = { defaultTimezone: 'Asia/Kolkata' };

  // A & D. Schedule lookup rejects -> scheduleUnavailable=true, explicit unavailable notice, & remaining context preserved
  const failedCtx = await buildCompanionContext({
    deviceId: 'CHITTI_001',
    deviceService: baseDeviceService,
    scheduleService: {
      async getScheduleSnapshot() {
        throw new Error('Supabase schedule table timeout');
      }
    },
    commandService: baseCommandService,
    config: baseConfig,
    now: fixedNow
  });
  assert.equal(failedCtx.summary.scheduleUnavailable, true);
  assert.match(failedCtx.contextBlock, /Calendar & Reminders: temporarily unavailable/);
  assert.doesNotMatch(failedCtx.contextBlock, /Today Calendar Events: none scheduled\./);
  assert.equal(failedCtx.summary.deviceOnline, true);
  assert.equal(failedCtx.summary.weather.available, true);
  assert.equal(failedCtx.summary.water.count, 3);
  assert.equal(failedCtx.summary.lastCommand?.type, 'EMOTION');
  assert.match(failedCtx.contextBlock, /Live Weather Telemetry: 28\.4 C, Clear sky, humidity 62%/);

  // B. Successful empty schedule -> scheduleUnavailable=false and preserves "none scheduled."
  const emptyCtx = await buildCompanionContext({
    deviceId: 'CHITTI_001',
    deviceService: baseDeviceService,
    scheduleService: {
      async getScheduleSnapshot() {
        return { calendarEvents: [], reminders: [] };
      }
    },
    commandService: baseCommandService,
    config: baseConfig,
    now: fixedNow
  });
  assert.equal(emptyCtx.summary.scheduleUnavailable, false);
  assert.match(emptyCtx.contextBlock, /Today Calendar Events: none scheduled\./);
  assert.doesNotMatch(emptyCtx.contextBlock, /Calendar & Reminders: temporarily unavailable/);

  // C. Successful populated schedule -> events & reminders included cleanly with scheduleUnavailable=false
  const populatedCtx = await buildCompanionContext({
    deviceId: 'CHITTI_001',
    deviceService: baseDeviceService,
    scheduleService: {
      async getScheduleSnapshot() {
        return {
          calendarEvents: [
            { id: 'ev-1', date: '2026-12-20', time: '16:30', title: 'Project Demo Review', personName: 'Team 2.0', repeat: 'NONE' }
          ],
          reminders: [
            { id: 'rem-1', title: 'Drink Water', type: 'WATER', startTime: '09:00', enabled: true }
          ]
        };
      }
    },
    commandService: baseCommandService,
    config: baseConfig,
    now: fixedNow
  });
  assert.equal(populatedCtx.summary.scheduleUnavailable, false);
  assert.equal(populatedCtx.summary.todayEventCount, 1);
  assert.equal(populatedCtx.summary.activeReminderCount, 1);
  assert.match(populatedCtx.contextBlock, /Today Calendar Events: 16:30 Project Demo Review \(Team 2\.0\)/);
  assert.match(populatedCtx.contextBlock, /Active Reminders: Drink Water \(WATER @ 09:00\)/);
});

test('Phase 3 Priority 2 (HTTP integration): POST /api/ai/chat returns 502 AI_MALFORMED_RESPONSE and GET /api/ai/context survives schedule failures', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p3-p2-'));
  const storageFile = path.join(tmpDir, 'store.json');
  const passcode = 'priority2-passcode-1234';
  const deviceToken = 'priority2-device-token-1234';

  const appCtx = createApp({
    port: 0,
    logLevel: 'error',
    storageFile,
    deviceToken,
    dashboardPasscode: passcode,
    dashboardSessionSecret: 'priority2-session-secret-0123456789abcdef',
    storageBackend: 'json',
    geminiApiKey: 'test-gemini-key-for-priority-2',
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: 2500,
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: '{"reply": "Broken mid-stream' };
        }
      }
    })
  });

  await appCtx.storage.init();
  // Inject a storage failure for schedule reads to verify AI chat & context stay resilient
  appCtx.storage.getSchedules = async () => {
    throw new Error('Injected schedule DB failure');
  };

  const srv = await new Promise((resolve) => {
    const s = appCtx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = srv.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode })
    });
    const loginJson = await loginRes.json();
    assert.equal(loginRes.status, 200);
    const token = loginJson.token;

    // 1. GET /api/ai/context succeeds with scheduleUnavailable: true when DB schedule read throws
    const ctxRes = await fetch(`${baseUrl}/api/ai/context?deviceId=CHITTI_001`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const ctxJson = await ctxRes.json();
    assert.equal(ctxRes.status, 200);
    assert.equal(ctxJson.ok, true);
    assert.equal(ctxJson.context?.scheduleUnavailable, true);

    // 2. POST /api/ai/chat still reaches Gemini despite schedule failure and maps truncated JSON -> 502 AI_MALFORMED_RESPONSE
    const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        message: 'Tell me about today',
        sessionId: 'p2-http-test',
        deviceId: 'CHITTI_001'
      })
    });
    const chatJson = await chatRes.json();
    assert.equal(chatRes.status, 502);
    assert.equal(chatJson.ok, false);
    assert.equal(chatJson.error?.code, 'AI_MALFORMED_RESPONSE');
    assert.match(chatJson.error?.message || '', /malformed JSON/i);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    appCtx.scheduleService.stopScheduler?.();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
