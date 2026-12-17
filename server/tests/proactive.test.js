const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const {
  isHourWithinQuietHours,
  getProactiveTimeWindow
} = require('../src/services/proactiveService');

const TEST_DEVICE_TOKEN = 'test-proactive-device-token-123';
const TEST_PASSCODE = 'proactive-pass-789';

async function startProactiveServer(storageFileOverride = null) {
  const tmpDir = storageFileOverride ? path.dirname(storageFileOverride) : await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-proactive-'));
  const storageFile = storageFileOverride || path.join(tmpDir, 'store.json');

  const { app, storage, proactiveService } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile,
    geminiApiKey: 'fake-gemini-key'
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

  async function close({ keepFiles = false } = {}) {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    if (!keepFiles) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }

  return { req, login, proactiveService, storageFile, close };
}

test('Stage 6.3 Phase 3: Quiet hours wraparound & Asia/Kolkata time window helpers', () => {
  assert.equal(getProactiveTimeWindow(8), 'morning');
  assert.equal(getProactiveTimeWindow(14), 'afternoon');
  assert.equal(getProactiveTimeWindow(19), 'evening');
  assert.equal(getProactiveTimeWindow(23), 'night');

  const qhNight = { enabled: true, startHour: 22, endHour: 7 };
  assert.equal(isHourWithinQuietHours(23, qhNight), true);
  assert.equal(isHourWithinQuietHours(2, qhNight), true);
  assert.equal(isHourWithinQuietHours(6, qhNight), true);
  assert.equal(isHourWithinQuietHours(7, qhNight), false);
  assert.equal(isHourWithinQuietHours(21, qhNight), false);
  assert.equal(isHourWithinQuietHours(23, { enabled: false, startHour: 22, endHour: 7 }), false);
});

test('Stage 6.3 Phase 3: Multilingual greetings, quiet hours, context & inactivity check-ins, dedup, rate limits & restart persistence', async () => {
  const srv = await startProactiveServer();
  let storageFile;
  try {
    storageFile = srv.storageFile;
    const token = await srv.login();
    const h = { Authorization: `Bearer ${token}` };

    // Unauthenticated rejected
    assert.equal((await srv.req('GET', '/api/ai/proactive')).status, 401);

    // Validate patch boundaries
    assert.equal(
      (await srv.req('PUT', '/api/ai/proactive/settings', { headers: h, body: { inactivityMinutes: 1 } })).status,
      400
    );

    // 1. Quiet hours (22:00 - 07:00 IST) blocks 23:30 IST (18:00 UTC)
    const nightQuietMs = Date.parse('2026-12-18T18:00:00Z'); // 23:30 IST
    const quietOut = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      clientActive: true,
      nowMs: nightQuietMs
    });
    assert.equal(quietOut.triggered, false);
    assert.equal(quietOut.reason, 'QUIET_HOURS_ACTIVE');

    // 2. Inactive dashboard client never triggers
    const morningMs = Date.parse('2026-12-18T03:00:00Z'); // 08:30 IST
    const inactiveClient = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      clientActive: false,
      nowMs: morningMs
    });
    assert.equal(inactiveClient.triggered, false);
    assert.equal(inactiveClient.reason, 'CLIENT_INACTIVE');

    // 3. Morning greeting in Tanglish
    const morningOut = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      preferredLanguage: 'TANGLISH',
      clientActive: true,
      nowMs: morningMs
    });
    assert.equal(morningOut.triggered, true);
    assert.equal(morningOut.message.kind, 'GREETING');
    assert.equal(morningOut.message.language, 'TANGLISH');
    assert.equal(morningOut.message.slotKey, 'greeting:2026-12-18:morning');

    // 4. Frequency cooldown prevents immediate second trigger
    const tooSoon = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      clientActive: true,
      nowMs: morningMs + 5 * 60000
    });
    assert.equal(tooSoon.triggered, false);
    assert.equal(tooSoon.reason, 'FREQUENCY_COOLDOWN');

    // 5. Bring online with rainy weather & today calendar event -> Context check-in after cooldown (Tamil)
    await srv.req('POST', '/api/device/heartbeat', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 24.0,
        wxCode: 61,
        waterCount: 1,
        waterGoal: 8
      }
    });
    await srv.req('POST', '/api/calendar/events', {
      headers: h,
      body: { deviceId: 'CHITTI_001', title: 'Project Demo', type: 'PERSONAL', date: '2026-12-18', time: '10:30' }
    });

    const ctxOut = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      preferredLanguage: 'TAMIL',
      clientActive: true,
      nowMs: morningMs + 50 * 60000 // +50 min (09:20 IST, still morning slot -> dedup skips morning greeting!)
    });
    assert.equal(ctxOut.triggered, true);
    assert.equal(ctxOut.message.kind, 'CONTEXT_EVENT');
    assert.equal(ctxOut.message.language, 'TAMIL');
    assert.equal(ctxOut.status.sentCountToday, 2);

    // 6. Pause proactive checks -> blocks triggers
    const pauseRes = await srv.req('PUT', '/api/ai/proactive/settings', {
      headers: h,
      body: { paused: true }
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.data.preferences.paused, true);

    const pausedOut = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      clientActive: true,
      nowMs: morningMs + 120 * 60000
    });
    assert.equal(pausedOut.triggered, false);
    assert.equal(pausedOut.reason, 'PROACTIVE_PAUSED');

    // Resume and configure short limits for inactivity test
    await srv.req('PUT', '/api/ai/proactive/settings', {
      headers: h,
      body: {
        paused: false,
        greetingsEnabled: false,
        contextCheckInsEnabled: false,
        inactivityCheckInsEnabled: true,
        inactivityMinutes: 10,
        minIntervalMinutes: 10,
        maxPerDay: 5
      }
    });

    const actAt = morningMs + 130 * 60000;
    await srv.proactiveService.recordUserActivity('CHITTI_001', { nowMs: actAt });

    // 7. Only 5 min since activity -> NO_DUE_MESSAGE
    const activeRecently = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      clientActive: true,
      nowMs: actAt + 5 * 60000
    });
    assert.equal(activeRecently.triggered, false);
    assert.equal(activeRecently.reason, 'NO_DUE_MESSAGE');

    // 8. 15 min idle -> INACTIVITY_CHECKIN fires in English
    const idleHit = await srv.proactiveService.evaluateAndMaybeTrigger({
      deviceId: 'CHITTI_001',
      preferredLanguage: 'ENGLISH',
      clientActive: true,
      nowMs: actAt + 15 * 60000
    });
    assert.equal(idleHit.triggered, true);
    assert.equal(idleHit.message.kind, 'INACTIVITY_CHECKIN');
    assert.equal(idleHit.message.language, 'ENGLISH');

    // Close server WITHOUT deleting store.json, restart, verify persisted prefs & sentCountToday!
    await srv.close({ keepFiles: true });
    const srvRestarted = await startProactiveServer(storageFile);
    try {
      const token2 = await srvRestarted.login();
      const stateAfterRestart = await srvRestarted.req('GET', '/api/ai/proactive', {
        headers: { Authorization: `Bearer ${token2}` }
      });
      assert.equal(stateAfterRestart.status, 200);
      assert.equal(stateAfterRestart.data.preferences.inactivityMinutes, 10);
      assert.equal(stateAfterRestart.data.recentMessages.length, 3);

      const sameDaySnap = await srvRestarted.proactiveService.getStateSnapshot('CHITTI_001', actAt + 15 * 60000);
      assert.equal(sameDaySnap.status.sentCountToday, 3);
    } finally {
      await srvRestarted.close();
    }
  } catch (err) {
    await srv.close().catch(() => {});
    throw err;
  }
});
