const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { VALID_EMOTIONS } = require('../src/utils/validators');

const TEST_DEVICE_TOKEN = 'test-stage42-device-token-abcdef';
const TEST_PASSCODE = 'stage42-passcode-123';

async function startProtocolServer(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s42-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage, config } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    deviceOfflineThresholdMs: overrides.deviceOfflineThresholdMs || 120,
    pollingIntervalMs: 1500,
    storageFile,
    ...overrides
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

  async function loginDashboard() {
    const login = await req('POST', '/api/auth/login', {
      body: { passcode: TEST_PASSCODE }
    });
    assert.equal(login.status, 200);
    return login.data.token;
  }

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { req, loginDashboard, config, close };
}

function makeEsp32SyncBody(overrides = {}) {
  return {
    deviceId: 'CHITTI_001',
    emotion: 'NEUTRAL',
    page: 'FACE',
    sleeping: false,
    nightNow: false,
    lonelyMode: false,
    charging: false,
    batPct: -1,
    waterCount: 2,
    waterGoal: 8,
    weatherOK: true,
    wxTemp: 28.5,
    wxHumidity: 61,
    wxCode: 1,
    wifiConnected: true,
    wifiRssi: -52,
    mpuOK: true,
    touchActive: false,
    tilt: 0.042,
    shakeEnergy: 0.15,
    todayHasOcc: false,
    occasion: '',
    activeMsg: '',
    firmwareVersion: '4.2.0',
    uptimeSec: 120,
    freeHeap: 210000,
    minFreeHeap: 192000,
    lastInteractionMs: 1200,
    weatherStackMinFree: 9600,
    loopStackMinFree: 4800,
    acknowledgedIds: [],
    ...overrides
  };
}

test('Stage 4.2: Command contracts support all 7 firmware command types and all 11 emotions', async () => {
  const srv = await startProtocolServer();
  try {
    const dashToken = await srv.loginDashboard();
    const dashHeaders = { Authorization: `Bearer ${dashToken}` };
    const devHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    const createdIds = [];
    for (const emotion of VALID_EMOTIONS) {
      const r = await srv.req('POST', '/api/commands/emotion', {
        headers: dashHeaders,
        body: { emotion, durationMs: 3000, priority: 2, wakeIfSleeping: true }
      });
      assert.equal(r.status, 201);
      createdIds.push(r.data.command.id);
    }

    const customText = await srv.req('POST', '/api/commands/display', {
      headers: dashHeaders,
      body: { title: 'STAGE 4.2', text: 'Two-way sync live!', durationMs: 5000, wakeIfSleeping: true }
    });
    assert.equal(customText.status, 201);
    createdIds.push(customText.data.command.id);

    for (const [type, payload] of [
      ['WAKE', {}],
      ['SLEEP', {}],
      ['LOG_WATER', { wakeIfSleeping: true }],
      ['PAGE', { page: 'WEATHER', durationMs: 6000, wakeIfSleeping: true }],
      ['WEATHER_REFRESH', {}]
    ]) {
      const r = await srv.req('POST', '/api/commands', {
        headers: dashHeaders,
        body: { type, payload }
      });
      assert.equal(r.status, 201);
      createdIds.push(r.data.command.id);
    }

    // Device sync receives all 16 commands and transitions them to DELIVERED
    const sync1 = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody()
    });
    assert.equal(sync1.status, 200);
    assert.equal(sync1.data.ok, true);
    assert.equal(sync1.data.commands.length, createdIds.length);
    assert.equal(sync1.data.pollingIntervalMs, 1500);

    for (const id of createdIds) {
      const track = await srv.req('GET', `/api/dashboard/commands/${id}`, { headers: dashHeaders });
      assert.equal(track.status, 200);
      assert.equal(track.data.command.status, 'DELIVERED');
    }

    // Second sync acknowledges all commands cleanly (State transition DELIVERED -> ACKNOWLEDGED)
    const sync2 = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody({
        emotion: 'HAPPY',
        acknowledgedIds: createdIds
      })
    });
    assert.equal(sync2.status, 200);
    assert.equal(sync2.data.ackResult.acknowledged.length, createdIds.length);
    assert.equal(sync2.data.commands.length, 0);

    // Duplicate ACK after retry must be idempotent and never error
    const syncDupAck = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody({
        emotion: 'HAPPY',
        acknowledgedIds: [createdIds[0], 'non-existent-id']
      })
    });
    assert.equal(syncDupAck.status, 200);
    assert.deepEqual(syncDupAck.data.ackResult.alreadyAcknowledged, [createdIds[0]]);
    assert.deepEqual(syncDupAck.data.ackResult.notFound, ['non-existent-id']);

    // Verify real telemetry & Stage 4.2 capabilities appear on dashboard monitor without exposing secrets
    const dashStatus = await srv.req('GET', '/api/dashboard/status', { headers: dashHeaders });
    assert.equal(dashStatus.status, 200);
    assert.equal(dashStatus.data.device.online, true);
    assert.equal(dashStatus.data.device.status.firmwareVersion, '4.2.0');
    assert.equal(dashStatus.data.device.status.touchActive, false);
    assert.equal(dashStatus.data.device.status.tilt, 0.042);
    assert.equal(dashStatus.data.device.status.shakeEnergy, 0.15);
    assert.equal(dashStatus.data.capabilities.httpPollingEnabledInFirmware, true);
    assert.equal(JSON.stringify(dashStatus.data).includes(TEST_DEVICE_TOKEN), false);
  } finally {
    await srv.close();
  }
});

test('Stage 4.2: Offline reconnection preserves pending commands and increments deliveryCount on retry', async () => {
  const srv = await startProtocolServer({ deviceOfflineThresholdMs: 90 });
  try {
    const dashToken = await srv.loginDashboard();
    const dashHeaders = { Authorization: `Bearer ${dashToken}` };
    const devHeaders = { Authorization: `Bearer ${TEST_DEVICE_TOKEN}` };

    // Initial heartbeat marks device online
    const hb = await srv.req('POST', '/api/device/heartbeat', {
      headers: devHeaders,
      body: makeEsp32SyncBody({ uptimeSec: 10 })
    });
    assert.equal(hb.status, 200);
    assert.equal(hb.data.device.online, true);

    // Wait past offline threshold
    await new Promise((r) => setTimeout(r, 140));
    const offlineStatus = await srv.req('GET', '/api/dashboard/status', { headers: dashHeaders });
    assert.equal(offlineStatus.data.device.online, false);

    // Queue command while device is offline
    const cmdRes = await srv.req('POST', '/api/commands/emotion', {
      headers: dashHeaders,
      body: { emotion: 'EXCITED', durationMs: 4000, priority: 3 }
    });
    assert.equal(cmdRes.status, 201);
    const cmdId = cmdRes.data.command.id;

    // Device reconnects and syncs twice without acking yet (simulating transient dropped response)
    const firstSync = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody({ uptimeSec: 45 })
    });
    assert.equal(firstSync.status, 200);
    assert.equal(firstSync.data.commands.length, 1);
    assert.equal(firstSync.data.commands[0].id, cmdId);

    const retrySync = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody({ uptimeSec: 47 })
    });
    assert.equal(retrySync.status, 200);
    assert.equal(retrySync.data.commands.length, 1);
    assert.equal(retrySync.data.device.online, true);

    // Final ack completes delivery
    const ackRes = await srv.req('POST', '/api/device/ack', {
      headers: devHeaders,
      body: { deviceId: 'CHITTI_001', commandIds: [cmdId] }
    });
    assert.equal(ackRes.status, 200);
    assert.deepEqual(ackRes.data.ackResult.acknowledged, [cmdId]);

    const tracked = await srv.req('GET', `/api/dashboard/commands/${cmdId}`, { headers: dashHeaders });
    assert.equal(tracked.data.command.status, 'ACKNOWLEDGED');
    assert.equal(tracked.data.command.deliveryCount, 2);
  } finally {
    await srv.close();
  }
});

test('Stage 4.2: Rejects invalid commands, invalid telemetry bounds, and unauthenticated device calls', async () => {
  const srv = await startProtocolServer();
  try {
    const dashToken = await srv.loginDashboard();
    const dashHeaders = { Authorization: `Bearer ${dashToken}` };
    const devHeaders = { 'x-device-token': 'wrong-token' };

    const missingAuth = await srv.req('POST', '/api/device/sync', {
      body: makeEsp32SyncBody()
    });
    assert.equal(missingAuth.status, 401);

    const badAuth = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeEsp32SyncBody()
    });
    assert.equal(badAuth.status, 403);

    const unknownCmd = await srv.req('POST', '/api/commands', {
      headers: dashHeaders,
      body: { type: 'REBOOT', payload: {} }
    });
    assert.equal(unknownCmd.status, 400);

    const badEmotion = await srv.req('POST', '/api/commands/emotion', {
      headers: dashHeaders,
      body: { emotion: 'FLYING' }
    });
    assert.equal(badEmotion.status, 400);

    const emptyText = await srv.req('POST', '/api/commands/display', {
      headers: dashHeaders,
      body: { text: '   ' }
    });
    assert.equal(emptyText.status, 400);

    const badTilt = await srv.req('POST', '/api/device/sync', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: makeEsp32SyncBody({ tilt: 999 })
    });
    assert.equal(badTilt.status, 400);
  } finally {
    await srv.close();
  }
});
