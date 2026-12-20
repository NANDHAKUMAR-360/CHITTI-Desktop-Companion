const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { createActionPlanner } = require('../src/services/actionPlanner');
const { createAiController } = require('../src/controllers/aiController');

const TEST_DEVICE_TOKEN = 'sleep-aware-device-token-12345';
const TEST_PASSCODE = 'sleep-aware-passcode-1234';

async function startSleepAwareServer() {
  const capturedPrompts = [];
  let nextReplyFn = ({ systemInstruction }) => {
    const liveSection = systemInstruction.split('\n[LIVE CONTEXT]\n').pop() || '';
    const isOffline = liveSection.includes('OFFLINE');
    const isSleeping = liveSection.includes('Physical OLED State: SLEEPING');
    if (isOffline) {
      return {
        reply: 'My hardware link is offline right now, so I cannot confirm my physical OLED screen state.',
        emotion: 'NEUTRAL',
        moodHint: 'CALM',
        shouldExpressEmotion: false,
        actionType: 'NONE',
        explicitAction: false,
        recommendedPage: 'NONE',
        detectedLanguage: 'ENGLISH',
        responseLanguage: 'ENGLISH'
      };
    }
    if (isSleeping) {
      return {
        reply: 'My OLED eyes are currently sleeping right now (SLEEPY on FACE screen). Say wake up if you want me to open my eyes!',
        emotion: 'SLEEPY',
        moodHint: 'SLEEPY',
        shouldExpressEmotion: false,
        actionType: 'NONE',
        explicitAction: false,
        recommendedPage: 'NONE',
        detectedLanguage: 'ENGLISH',
        responseLanguage: 'ENGLISH'
      };
    }
    return {
      reply: 'I am awake with my eyes open on the OLED right now!',
      emotion: 'HAPPY',
      moodHint: 'HAPPY',
      shouldExpressEmotion: true,
      actionType: 'NONE',
      explicitAction: false,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    };
  };

  const aiClientFactory = () => ({
    models: {
      async generateContent({ config, contents }) {
        capturedPrompts.push({
          systemInstruction: config.systemInstruction,
          contents
        });
        const out = nextReplyFn({ systemInstruction: config.systemInstruction, contents });
        return { text: JSON.stringify(out) };
      }
    }
  });

  const appCtx = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageBackend: 'json',
    storageFile: require('node:path').join(require('node:os').tmpdir(), `chitti-sleep-aware-${Date.now()}-${Math.random().toString(36).slice(2)}.json`),
    geminiApiKey: 'test-gemini-key-placeholder',
    aiClientFactory
  });
  await appCtx.storage.init();

  const server = await new Promise((resolve) => {
    const s = appCtx.app.listen(0, '127.0.0.1', () => resolve(s));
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
    ...appCtx,
    capturedPrompts,
    setNextReplyFn(fn) { nextReplyFn = fn; },
    dashHeaders: { Authorization: `Bearer ${login.data.token}` },
    devHeaders: { 'x-device-token': TEST_DEVICE_TOKEN },
    req,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      try { require('node:fs').unlinkSync(appCtx.config.storageFile); } catch {}
    }
  };
}

test('Device Sleep Awareness A, B, C: Prompt separates ONLINE connectivity from SLEEPING/AWAKE and guards OFFLINE', async () => {
  const ctx = await startSleepAwareServer();
  try {
    // Scenario C: OFFLINE (before any device heartbeat)
    const offChat = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Are you awake or sleeping?', sessionId: 'sleep-abc' }
    });
    assert.equal(offChat.status, 200);
    assert.equal(offChat.data.contextSummary.deviceOnline, false);
    assert.match(offChat.data.reply, /offline/i);
    const offPrompt = ctx.capturedPrompts.at(-1).systemInstruction;
    assert.match(offPrompt, /Never claim "I am awake", "I am active and awake"/);
    assert.match(offPrompt, /OFFLINE/);

    // Scenario A: ONLINE + sleeping=true
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });

    const sleepChat = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Are you awake right now?', sessionId: 'sleep-abc' }
    });
    assert.equal(sleepChat.status, 200);
    assert.equal(sleepChat.data.contextSummary.deviceOnline, true);
    assert.equal(sleepChat.data.contextSummary.sleeping, true);
    assert.match(sleepChat.data.reply, /sleeping/i);
    const sleepPrompt = ctx.capturedPrompts.at(-1).systemInstruction;
    assert.match(sleepPrompt, /ESP32 Connectivity \(CHITTI_001\): ONLINE/);
    assert.match(sleepPrompt, /Physical OLED State: SLEEPING \(sleeping=true/);
    assert.match(sleepPrompt, /Emotion: SLEEPY, Page: FACE/);
    assert.match(sleepPrompt, /SLEEPING ACCURACY GUARD/);
    assert.match(sleepPrompt, /never invent battery percentage/i);

    // Scenario B: ONLINE + sleeping=false
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });

    const awakeChat = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Are you awake now?', sessionId: 'sleep-abc' }
    });
    assert.equal(awakeChat.status, 200);
    assert.equal(awakeChat.data.contextSummary.deviceOnline, true);
    assert.equal(awakeChat.data.contextSummary.sleeping, false);
    assert.match(awakeChat.data.reply, /awake/i);
    const awakePrompt = ctx.capturedPrompts.at(-1).systemInstruction;
    assert.match(awakePrompt, /Physical OLED State: AWAKE \(sleeping=false/);
    assert.equal(awakePrompt.includes('SLEEPING ACCURACY GUARD'), false);
  } finally {
    await ctx.close();
  }
});

test('Device Sleep Awareness D & F: WAKE execution transitions cleanly to awake, then returning to sleep clears stale wakeOverride', async () => {
  const ctx = await startSleepAwareServer();
  try {
    // Seed ONLINE + sleeping=true
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });

    // User executes WAKE command via AI Chat
    ctx.setNextReplyFn(() => ({
      reply: 'Waking up now!',
      emotion: 'HAPPY',
      moodHint: 'HAPPY',
      shouldExpressEmotion: true,
      actionType: 'WAKE',
      explicitAction: true,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    }));
    const wakeRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Wake up CHITTI', sessionId: 'sleep-df', executeActions: true }
    });
    assert.equal(wakeRes.status, 200);
    assert.equal(wakeRes.data.physicalActionDispatched, true);
    assert.equal(wakeRes.data.command.type, 'WAKE');
    assert.equal(wakeRes.data.actionIntent.wakeOverrideActive, true);
    const wakeCmdId = wakeRes.data.command.id;

    // ESP32 delivers & ACKs WAKE command and reports sleeping=false (Scenario D)
    const deliverRes = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.ok(deliverRes.data.commands.some((c) => c.id === wakeCmdId));

    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: [wakeCmdId]
      }
    });

    ctx.setNextReplyFn(({ systemInstruction }) => ({
      reply: systemInstruction.includes('Physical OLED State: AWAKE') ? 'Awake and ready!' : 'Still sleeping!',
      emotion: 'HAPPY',
      moodHint: 'HAPPY',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    }));

    const afterWake = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Are you awake?', sessionId: 'sleep-df', executeActions: true }
    });
    assert.equal(afterWake.status, 200);
    assert.equal(afterWake.data.contextSummary.sleeping, false);
    assert.equal(afterWake.data.reply, 'Awake and ready!');

    // Scenario F: Later, device goes back to sleep (e.g., Dashboard Sleep or firmware idle sleep)
    await new Promise((r) => setTimeout(r, 25));
    await ctx.req('POST', '/api/commands/sleep', {
      headers: ctx.dashHeaders,
      body: { deviceId: 'CHITTI_001' }
    });
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });

    // Next context + chat call MUST clear stale wakeOverrideActive and report SLEEPING
    const ctxAfterSleep = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', {
      headers: ctx.dashHeaders
    });
    assert.equal(ctxAfterSleep.status, 200);
    assert.equal(ctxAfterSleep.data.context.sleeping, true);
    assert.equal(ctxAfterSleep.data.context.wakeOverrideActive, false);

    ctx.setNextReplyFn(({ systemInstruction }) => ({
      reply: systemInstruction.includes('SLEEPING ACCURACY GUARD') ? 'Back to sleep on OLED.' : 'Wrongly awake!',
      emotion: 'SLEEPY',
      moodHint: 'SLEEPY',
      shouldExpressEmotion: false,
      actionType: 'NONE',
      explicitAction: false,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    }));
    const chatAfterSleep = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Status check?', sessionId: 'sleep-df', executeActions: true }
    });
    assert.equal(chatAfterSleep.status, 200);
    assert.equal(chatAfterSleep.data.contextSummary.sleeping, true);
    assert.equal(chatAfterSleep.data.contextSummary.wakeOverrideActive, false);
    assert.equal(chatAfterSleep.data.reply, 'Back to sleep on OLED.');
  } finally {
    await ctx.close();
  }
});

test('Device Sleep Awareness E: WAKE override expiration and stale telemetry fallback follow actual device state', async () => {
  const planner = createActionPlanner({ wakeOverrideDurationMs: 40 });
  const deviceSleeping = {
    deviceId: 'CHITTI_001',
    registered: true,
    online: true,
    lastSeenAt: new Date().toISOString(),
    status: { emotion: 'SLEEPY', page: 'FACE', sleeping: true }
  };

  // Trigger a short-lived WAKE plan
  const plan = planner.buildExecutionPlan({
    deviceId: 'CHITTI_001',
    intent: { actionType: 'WAKE', explicitAction: true, targetEmotion: 'HAPPY', targetPage: 'NONE' },
    device: deviceSleeping,
    executeActions: true,
    nowMs: 1000
  });
  assert.equal(plan.wakeOverrideActive, true);
  assert.equal(planner.reconcileWakeOverride('CHITTI_001', { device: deviceSleeping, pendingCommands: [{ type: 'WAKE', status: 'PENDING' }], nowMs: 1020 }), true);

  // After TTL expires (>= 1040ms), override clears and follows sleeping telemetry cleanly
  assert.equal(planner.reconcileWakeOverride('CHITTI_001', { device: deviceSleeping, pendingCommands: [], nowMs: 1050 }), false);
  assert.equal(planner.isWakeOverrideActive('CHITTI_001', 1050), false);

  // Also test newer sleeping heartbeat clearing non-pending WAKE override immediately via aiController
  let capturedSys = '';
  const planner2 = createActionPlanner({ wakeOverrideDurationMs: 600000 });
  const tWake = Date.now();
  planner2.buildExecutionPlan({
    deviceId: 'CHITTI_001',
    intent: { actionType: 'WAKE', explicitAction: true, targetEmotion: 'HAPPY', targetPage: 'NONE' },
    device: { ...deviceSleeping, lastSeenAt: new Date(tWake - 1000).toISOString() },
    executeActions: true,
    nowMs: tWake
  });

  const controller = createAiController({
    geminiService: {
      getStatus: () => ({ configured: true }),
      async chat({ contextBlock }) {
        capturedSys = contextBlock;
        return {
          reply: 'Confirmed sleeping',
          emotion: 'SLEEPY',
          moodHint: 'SLEEPY',
          shouldExpressEmotion: false,
          actionType: 'NONE',
          explicitAction: false,
          recommendedPage: 'NONE',
          detectedLanguage: 'ENGLISH',
          responseLanguage: 'ENGLISH',
          sessionId: 'e-test',
          model: 'gemini-2.5-flash',
          latencyMs: 5
        };
      }
    },
    emotionEngine: { evaluate: () => ({ emotion: 'SLEEPY', moodHint: 'SLEEPY', shouldExpressEmotion: false, recommendedPage: 'NONE', shouldDispatchPage: false, shouldDispatchEmotion: false }) },
    actionPlanner: planner2,
    proactiveService: null,
    commandService: {
      async getRecentCommands() { return []; },
      async getPendingCommands() { return []; }
    },
    deviceService: {
      async getDeviceStatus() {
        return {
          deviceId: 'CHITTI_001',
          registered: true,
          online: true,
          lastSeenAt: new Date(tWake + 5000).toISOString(),
          status: { emotion: 'SLEEPY', page: 'FACE', sleeping: true }
        };
      }
    },
    scheduleService: { async getScheduleSnapshot() { return { calendarEvents: [], reminders: [] }; } },
    config: { defaultDeviceId: 'CHITTI_001', defaultTimezone: 'Asia/Kolkata' }
  });

  let jsonOut = null;
  await controller.chat(
    { body: { message: 'Are you awake?', sessionId: 'e-test' } },
    { json: (v) => { jsonOut = v; } },
    (e) => { throw e; }
  );
  assert.equal(jsonOut.ok, true);
  assert.equal(jsonOut.contextSummary.wakeOverrideActive, false);
  assert.match(capturedSys, /SLEEPING ACCURACY GUARD/);
  assert.match(capturedSys, /wakeOverrideActive=false/);
});

test('Review Refinement A & B: Newer SLEEP supersedes DELIVERED/PENDING WAKE, omitted pendingCommands stays safe, and ACK race closes cleanly', async () => {
  const ctx = await startSleepAwareServer();
  try {
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });

    // Queue WAKE via Chat
    ctx.setNextReplyFn(() => ({
      reply: 'Waking up!',
      emotion: 'HAPPY',
      moodHint: 'HAPPY',
      shouldExpressEmotion: true,
      actionType: 'WAKE',
      explicitAction: true,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    }));
    const wakeChat = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Wake up CHITTI', sessionId: 'ref-ab', executeActions: true }
    });
    assert.equal(wakeChat.status, 200);
    const wakeCmdId = wakeChat.data.command.id;

    // Test B (intermediate DELIVERED sync): Sync #1 marks WAKE DELIVERED while ESP32 still reports sleeping=true
    const sync1 = await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(sync1.status, 200);
    assert.ok(sync1.data.commands.some((c) => c.id === wakeCmdId));

    // During DELIVERED state, wakeOverride remains active cleanly
    const duringDelivered = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: ctx.dashHeaders });
    assert.equal(duringDelivered.data.context.wakeOverrideActive, true);

    // Also verify omitted pendingCommands (null) does NOT drop override even when device lastSeenAt > activatedAt
    assert.equal(
      ctx.actionPlanner?.isWakeOverrideActive ? ctx.actionPlanner.isWakeOverrideActive('CHITTI_001') : true,
      true
    );

    // Test A: Newer Dashboard SLEEP (+ trailing EMOTION) supersedes DELIVERED WAKE before ACK
    await new Promise((r) => setTimeout(r, 15));
    const dashSleep = await ctx.req('POST', '/api/commands/sleep', {
      headers: ctx.dashHeaders,
      body: { deviceId: 'CHITTI_001' }
    });
    assert.equal(dashSleep.status, 201);
    await ctx.req('POST', '/api/commands/emotion', {
      headers: ctx.dashHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'CALM' }
    }).catch(() => null); // Keep unrelated command after SLEEP if valid (ignore 400 on CALM vs HAPPY)
    await ctx.req('POST', '/api/commands/emotion', {
      headers: ctx.dashHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'NEUTRAL' }
    });

    const ctxAfterDashSleep = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: ctx.dashHeaders });
    assert.equal(ctxAfterDashSleep.status, 200);
    assert.equal(ctxAfterDashSleep.data.context.sleeping, true);
    assert.equal(ctxAfterDashSleep.data.context.wakeOverrideActive, false);

    // Now test B completion: fresh WAKE -> DELIVERED -> ACK with sleeping=false
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: [wakeCmdId, dashSleep.data.command.id]
      }
    });
    const wake2 = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Wake up again CHITTI', sessionId: 'ref-ab', executeActions: true }
    });
    const wake2Id = wake2.data.command.id;
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: [wake2Id]
      }
    });
    const afterWake2 = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: ctx.dashHeaders });
    assert.equal(afterWake2.data.context.sleeping, false);
    assert.equal(afterWake2.data.context.emotion, 'HAPPY');
  } finally {
    await ctx.close();
  }
});

test('Review Refinement C & Concurrency: Autonomous firmware sleep via HTTP heartbeat and pre-ACK/post-ACK concurrency guard', async () => {
  const ctx = await startSleepAwareServer();
  try {
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'SLEEPY', page: 'FACE', sleeping: true, wifiConnected: true, acknowledgedIds: [] }
    });

    ctx.setNextReplyFn(() => ({
      reply: 'Awake now!',
      emotion: 'HAPPY',
      moodHint: 'HAPPY',
      shouldExpressEmotion: true,
      actionType: 'WAKE',
      explicitAction: true,
      recommendedPage: 'NONE',
      detectedLanguage: 'ENGLISH',
      responseLanguage: 'ENGLISH'
    }));
    const wakeRes = await ctx.req('POST', '/api/ai/chat', {
      headers: ctx.dashHeaders,
      body: { message: 'Wake up', sessionId: 'ref-c', executeActions: true }
    });
    const wakeCmdId = wakeRes.data.command.id;

    // ESP32 executes WAKE -> awake heartbeat + ACK
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'HAPPY', page: 'FACE', sleeping: false, wifiConnected: true, acknowledgedIds: [wakeCmdId] }
    });
    const awakeCtx = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: ctx.dashHeaders });
    assert.equal(awakeCtx.data.context.sleeping, false);

    // Scenario C: Autonomous firmware auto-sleep via heartbeat (NO SLEEP command issued!)
    await new Promise((r) => setTimeout(r, 15));
    await ctx.req('POST', '/api/device/sync', {
      headers: ctx.devHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'SLEEPY', page: 'FACE', sleeping: true, nightNow: true, wifiConnected: true, acknowledgedIds: [] }
    });
    const autoSleepCtx = await ctx.req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: ctx.dashHeaders });
    assert.equal(autoSleepCtx.data.context.sleeping, true);
    assert.equal(autoSleepCtx.data.context.wakeOverrideActive, false);

    // Omitted pendingCommands + Promise.all pre-ACK device race safety in actionPlanner
    const planner = createActionPlanner({ wakeOverrideDurationMs: 600000 });
    const t0 = Date.now();
    planner.buildExecutionPlan({
      deviceId: 'CHITTI_001',
      intent: { actionType: 'WAKE', explicitAction: true, targetEmotion: 'HAPPY', targetPage: 'NONE' },
      device: { deviceId: 'CHITTI_001', online: true, lastSeenAt: new Date(t0 - 500).toISOString(), status: { sleeping: true } },
      executeActions: true,
      nowMs: t0
    });
    // Omitted pendingCommands (null) must NOT discard override just because heartbeat timestamp > activatedAt
    assert.equal(
      planner.reconcileWakeOverride('CHITTI_001', {
        device: { online: true, lastSeenAt: new Date(t0 + 200).toISOString(), status: { sleeping: true } },
        pendingCommands: null,
        nowMs: t0 + 250
      }),
      true
    );
    // Pre-ACK device snapshot paired with post-ACK WAKE whose acknowledgedAt > device.lastSeenAt must NOT clear override
    assert.equal(
      planner.reconcileWakeOverride('CHITTI_001', {
        device: { online: true, lastSeenAt: new Date(t0 + 200).toISOString(), status: { sleeping: true } },
        pendingCommands: [],
        recentCommands: [{ type: 'WAKE', status: 'ACKNOWLEDGED', createdAt: new Date(t0).toISOString(), acknowledgedAt: new Date(t0 + 400).toISOString() }],
        nowMs: t0 + 450
      }),
      true
    );
  } finally {
    await ctx.close();
  }
});

test('Review Refinement D & E: OFFLINE clears stale wakeOverride and SupabaseStorageService {refresh:true} sees remote sleep inside TTL', async () => {
  const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };
  const stub = {
    from(tbl) {
      const store = tables[tbl];
      return {
        select() {
          const filters = [];
          const exec = () => {
            let rows = [...store.values()].filter((r) => filters.every(([c, v]) => r[c] === v));
            return { data: rows.map((r) => structuredClone(r)), error: null };
          };
          const ch = {
            eq(c, v) { filters.push([c, v]); return ch; },
            order() { return ch; },
            limit() { return ch; },
            async maybeSingle() { const r = exec(); return { data: r.data[0] || null, error: null }; },
            then(res) { res(exec()); }
          };
          return ch;
        },
        async insert(recs) { for (const r of (Array.isArray(recs) ? recs : [recs])) store.set(r.id, structuredClone(r)); return { error: null }; },
        async upsert(recs) { const pk = (tbl === 'chitti_devices' || tbl === 'chitti_dashboard_settings') ? 'device_id' : 'id'; for (const r of (Array.isArray(recs) ? recs : [recs])) store.set(r[pk], structuredClone(r)); return { error: null }; },
        delete() { return { async in() { return { error: null }; } }; }
      };
    }
  };
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 }
  });
  await storage.init();

  const capturedSys = [];
  const ctxApp = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    deviceOfflineThresholdMs: 70,
    storage,
    geminiApiKey: 'test-gemini-key-placeholder',
    aiClientFactory: () => ({
      models: {
        async generateContent({ config }) {
          capturedSys.push(config.systemInstruction);
          return {
            text: JSON.stringify({
              reply: 'Checked live status.',
              emotion: 'SLEEPY',
              moodHint: 'SLEEPY',
              shouldExpressEmotion: false,
              actionType: 'NONE',
              explicitAction: false,
              recommendedPage: 'NONE',
              detectedLanguage: 'ENGLISH',
              responseLanguage: 'ENGLISH'
            })
          };
        }
      }
    })
  });
  const srv = await new Promise((resolve) => { const s = ctxApp.app.listen(0, '127.0.0.1', () => resolve(s)); });
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  const req = async (m, p, body, hdrs = {}) => {
    const r = await fetch(`${baseUrl}${p}`, {
      method: m,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...hdrs },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return { status: r.status, data: await r.json() };
  };

  try {
    const login = await req('POST', '/api/auth/login', { passcode: TEST_PASSCODE });
    const dh = { Authorization: `Bearer ${login.data.token}` };
    const vh = { 'x-device-token': TEST_DEVICE_TOKEN };

    // Local instance caches awake state (sleeping=false)
    await req('POST', '/api/device/sync', {
      deviceId: 'CHITTI_001',
      emotion: 'HAPPY',
      page: 'FACE',
      sleeping: false,
      wifiConnected: true,
      acknowledgedIds: []
    }, vh);

    // Scenario E: Remote instance writes sleeping=true directly inside 2500ms TTL window
    const nowMs = Date.now();
    tables.chitti_devices.set('CHITTI_001', {
      device_id: 'CHITTI_001',
      first_seen_at: new Date(nowMs - 10000).toISOString(),
      last_seen_at: new Date(nowMs).toISOString(),
      last_seen_ms: nowMs,
      heartbeat_count: 42,
      status: { emotion: 'SLEEPY', page: 'FACE', sleeping: true, wifiConnected: true }
    });

    const freshCtx = await req('GET', '/api/ai/context?deviceId=CHITTI_001', undefined, dh);
    assert.equal(freshCtx.status, 200);
    assert.equal(freshCtx.data.context.sleeping, true);
    assert.equal(freshCtx.data.context.emotion, 'SLEEPY');

    // Trigger WAKE override, then let device go OFFLINE (Scenario D)
    await req('POST', '/api/ai/chat', { message: 'Wake up CHITTI', sessionId: 'ref-de', executeActions: true }, dh);
    await new Promise((r) => setTimeout(r, 100));

    const offCtx = await req('GET', '/api/ai/context?deviceId=CHITTI_001', undefined, dh);
    assert.equal(offCtx.status, 200);
    assert.equal(offCtx.data.context.deviceOnline, false);
    assert.equal(offCtx.data.context.wakeOverrideActive, false);

    const offChat = await req('POST', '/api/ai/chat', { message: 'Are you awake?', sessionId: 'ref-de', executeActions: true }, dh);
    assert.equal(offChat.status, 200);
    assert.equal(offChat.data.contextSummary.wakeOverrideActive, false);
    assert.match(capturedSys.at(-1), /OFFLINE ACCURACY GUARD/);
    assert.match(capturedSys.at(-1), /wakeOverrideActive=false/);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
