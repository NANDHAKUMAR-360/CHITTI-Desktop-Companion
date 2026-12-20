const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

const TEST_TOKEN = 'test-chitti-device-token-123456';

async function startTestServer(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-test-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage, config } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_TOKEN,
    dashboardPasscode: overrides.dashboardPasscode !== undefined ? overrides.dashboardPasscode : null,
    deviceOfflineThresholdMs: overrides.deviceOfflineThresholdMs || 150,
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

  async function request(method, route, { body, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  async function close({ cleanup = true } = {}) {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    if (cleanup) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }

  return { baseUrl, storageFile, tmpDir, config, request, close };
}

test('1 & 2. Server starts and GET /api/health returns healthy status without secrets', async () => {
  const srv = await startTestServer();
  try {
    const { status, data } = await srv.request('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.status, 'healthy');
    assert.equal(data.storageType, 'json-file');
    assert.equal(data.pollingIntervalMs, 1500);
    assert.equal(JSON.stringify(data).includes(TEST_TOKEN), false);
  } finally {
    await srv.close();
  }
});

test('3. Device authentication rejects missing/wrong tokens and accepts valid token', async () => {
  const srv = await startTestServer();
  try {
    const missing = await srv.request('GET', '/api/device/status');
    assert.equal(missing.status, 401);
    assert.equal(missing.data.ok, false);

    const wrong = await srv.request('GET', '/api/device/status', {
      headers: { Authorization: 'Bearer wrong-token' }
    });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.data.ok, false);

    const validBearer = await srv.request('GET', '/api/device/status', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` }
    });
    assert.equal(validBearer.status, 200);
    assert.equal(validBearer.data.ok, true);
    assert.equal(validBearer.data.device.online, false);

    const validHeader = await srv.request('GET', '/api/device/status', {
      headers: { 'x-device-token': TEST_TOKEN }
    });
    assert.equal(validHeader.status, 200);
  } finally {
    await srv.close();
  }
});

test('4 & 5. Heartbeat updates device status and GET /api/device/status reflects updates', async () => {
  const srv = await startTestServer({ deviceOfflineThresholdMs: 5000 });
  try {
    const hb1 = await srv.request('POST', '/api/device/heartbeat', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        sleeping: false,
        wifiConnected: true,
        waterCount: 2,
        waterGoal: 8,
        uptimeSec: 120
      }
    });
    assert.equal(hb1.status, 200);
    assert.equal(hb1.data.ok, true);
    assert.equal(hb1.data.device.online, true);
    assert.equal(hb1.data.device.status.emotion, 'HAPPY');
    assert.equal(hb1.data.device.status.waterCount, 2);

    const hb2 = await srv.request('POST', '/api/device/heartbeat', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'EXCITED',
        sleeping: false,
        wifiConnected: true,
        waterCount: 3,
        waterGoal: 8,
        uptimeSec: 135
      }
    });
    assert.equal(hb2.status, 200);
    assert.equal(hb2.data.device.heartbeatCount, 2);

    const statusRes = await srv.request('GET', '/api/device/status?deviceId=CHITTI_001', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` }
    });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.device.online, true);
    assert.equal(statusRes.data.device.status.emotion, 'EXCITED');
    assert.equal(statusRes.data.device.status.waterCount, 3);
    assert.equal(statusRes.data.device.status.uptimeSec, 135);
    assert.equal(JSON.stringify(statusRes.data).includes(TEST_TOKEN), false);
  } finally {
    await srv.close();
  }
});

test('6, 7, 8 & 9. Command creation, pending retrieval, sync delivery, and idempotent acknowledgement', async () => {
  const srv = await startTestServer({ deviceOfflineThresholdMs: 5000 });
  try {
    const emoRes = await srv.request('POST', '/api/commands/emotion', {
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'love',
        durationMs: 3000,
        priority: 2
      }
    });
    assert.equal(emoRes.status, 201);
    assert.equal(emoRes.data.command.type, 'EMOTION');
    assert.equal(emoRes.data.command.payload.emotion, 'LOVE');
    assert.equal(emoRes.data.command.status, 'PENDING');

    const dispRes = await srv.request('POST', '/api/commands/display', {
      body: {
        deviceId: 'CHITTI_001',
        title: 'AI Reply',
        text: 'Drink some water soon!',
        durationMs: 6000
      }
    });
    assert.equal(dispRes.status, 201);
    assert.equal(dispRes.data.command.type, 'CUSTOM_TEXT');

    const wakeRes = await srv.request('POST', '/api/commands/wake', { body: { deviceId: 'CHITTI_001' } });
    assert.equal(wakeRes.status, 201);
    assert.equal(wakeRes.data.command.type, 'WAKE');

    const sleepRes = await srv.request('POST', '/api/commands/sleep', { body: { deviceId: 'CHITTI_001' } });
    assert.equal(sleepRes.status, 201);
    assert.equal(sleepRes.data.command.type, 'SLEEP');

    const waterRes = await srv.request('POST', '/api/commands', {
      body: { deviceId: 'CHITTI_001', type: 'LOG_WATER', payload: { wakeIfSleeping: true } }
    });
    assert.equal(waterRes.status, 201);
    assert.equal(waterRes.data.command.type, 'LOG_WATER');

    const pageRes = await srv.request('POST', '/api/commands', {
      body: { deviceId: 'CHITTI_001', type: 'PAGE', payload: { page: 'WEATHER', durationMs: 5000 } }
    });
    assert.equal(pageRes.status, 201);
    assert.equal(pageRes.data.command.type, 'PAGE');

    const wxRes = await srv.request('POST', '/api/commands', {
      body: { deviceId: 'CHITTI_001', type: 'WEATHER_REFRESH', payload: {} }
    });
    assert.equal(wxRes.status, 201);
    assert.equal(wxRes.data.command.type, 'WEATHER_REFRESH');

    // Pending queue shows all 7 commands
    const pendingRes = await srv.request('GET', '/api/commands/pending?deviceId=CHITTI_001');
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.data.count, 7);

    // ESP32 sync #1 delivers all 7 commands (marks DELIVERED, not lost until ACK)
    const sync1 = await srv.request('POST', '/api/device/sync', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        waterCount: 1,
        waterGoal: 8,
        uptimeSec: 60,
        acknowledgedIds: []
      }
    });
    assert.equal(sync1.status, 200);
    assert.equal(sync1.data.commands.length, 7);

    // Simulate dropped response: sync #2 with no ACK still returns unacknowledged commands
    const sync2 = await srv.request('POST', '/api/device/sync', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        waterCount: 1,
        waterGoal: 8,
        uptimeSec: 62,
        acknowledgedIds: []
      }
    });
    assert.equal(sync2.status, 200);
    assert.equal(sync2.data.commands.length, 7);

    // Acknowledge first 2 commands via /api/device/sync
    const ackBatch1 = [emoRes.data.command.id, dispRes.data.command.id];
    const sync3 = await srv.request('POST', '/api/device/sync', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'LOVE',
        sleeping: false,
        wifiConnected: true,
        waterCount: 1,
        waterGoal: 8,
        uptimeSec: 64,
        acknowledgedIds: ackBatch1
      }
    });
    assert.equal(sync3.status, 200);
    assert.deepEqual(sync3.data.ackResult.acknowledged, ackBatch1);
    assert.equal(sync3.data.commands.length, 5);

    // Duplicate acknowledgement is handled safely & idempotently
    const dupAck = await srv.request('POST', '/api/commands/ack', {
      body: {
        deviceId: 'CHITTI_001',
        acknowledgedIds: [ackBatch1[0], 'non-existent-id']
      }
    });
    assert.equal(dupAck.status, 200);
    assert.deepEqual(dupAck.data.ackResult.acknowledged, []);
    assert.deepEqual(dupAck.data.ackResult.alreadyAcknowledged, [ackBatch1[0]]);
    assert.deepEqual(dupAck.data.ackResult.notFound, ['non-existent-id']);

    // Acknowledge remaining 5 commands
    const remainingIds = sync3.data.commands.map((c) => c.id);
    const ackRest = await srv.request('POST', '/api/device/ack', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: { deviceId: 'CHITTI_001', acknowledgedIds: remainingIds }
    });
    assert.equal(ackRest.status, 200);
    assert.equal(ackRest.data.ackResult.acknowledged.length, 5);

    const pendingEmpty = await srv.request('GET', '/api/commands/pending?deviceId=CHITTI_001');
    assert.equal(pendingEmpty.status, 200);
    assert.equal(pendingEmpty.data.count, 0);
  } finally {
    await srv.close();
  }
});

test('10. Invalid request handling returns structured 400/404 errors', async () => {
  const srv = await startTestServer();
  try {
    const badEmotion = await srv.request('POST', '/api/commands/emotion', {
      body: { emotion: 'JEALOUS' }
    });
    assert.equal(badEmotion.status, 400);
    assert.equal(badEmotion.data.ok, false);
    assert.equal(badEmotion.data.error.code, 'INVALID_EMOTION');

    const emptyDisplay = await srv.request('POST', '/api/commands/display', {
      body: { text: '   ' }
    });
    assert.equal(emptyDisplay.status, 400);
    assert.equal(emptyDisplay.data.ok, false);

    const badHeartbeat = await srv.request('POST', '/api/device/heartbeat', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: { emotion: 'HAPPY', sleeping: 'nope', wifiConnected: true }
    });
    assert.equal(badHeartbeat.status, 400);
    assert.equal(badHeartbeat.data.ok, false);

    const badJson = await srv.request('POST', '/api/commands/emotion', {
      body: '{"emotion":'
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.data.error.code, 'INVALID_JSON');

    const notFound = await srv.request('GET', '/api/does-not-exist');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.data.error.code, 'NOT_FOUND');
  } finally {
    await srv.close();
  }
});

test('11. Offline device detection & persistent JSON store survival', async () => {
  const srv1 = await startTestServer({ deviceOfflineThresholdMs: 300 });
  const sharedStorage = srv1.storageFile;
  const sharedTmpDir = srv1.tmpDir;

  try {
    await srv1.request('POST', '/api/device/heartbeat', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        waterCount: 4,
        waterGoal: 8,
        uptimeSec: 300
      }
    });

    await srv1.request('POST', '/api/commands/emotion', {
      body: { deviceId: 'CHITTI_001', emotion: 'HAPPY', durationMs: 2500, priority: 2 }
    });

    const onlineCheck = await srv1.request('GET', '/api/device/status?deviceId=CHITTI_001', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` }
    });
    assert.equal(onlineCheck.data.device.online, true);

    // Wait past offline threshold (300 ms)
    await new Promise((r) => setTimeout(r, 360));

    const offlineCheck = await srv1.request('GET', '/api/device/status?deviceId=CHITTI_001', {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` }
    });
    assert.equal(offlineCheck.status, 200);
    assert.equal(offlineCheck.data.device.online, false);
    assert.equal(offlineCheck.data.pendingCount, 1);

    await srv1.close({ cleanup: false });

    // Re-open app against same JSON store file to verify persistence
    const srv2 = await startTestServer({
      deviceOfflineThresholdMs: 300,
      storageFile: sharedStorage
    });
    try {
      const persistedPending = await srv2.request('GET', '/api/commands/pending?deviceId=CHITTI_001');
      assert.equal(persistedPending.status, 200);
      assert.equal(persistedPending.data.count, 1);
      assert.equal(persistedPending.data.commands[0].payload.emotion, 'HAPPY');

      const persistedStatus = await srv2.request('GET', '/api/device/status?deviceId=CHITTI_001', {
        headers: { Authorization: `Bearer ${TEST_TOKEN}` }
      });
      assert.equal(persistedStatus.data.device.status.waterCount, 4);
      assert.equal(persistedStatus.data.device.online, false);
    } finally {
      await srv2.close({ cleanup: true });
    }
  } finally {
    await fs.rm(sharedTmpDir, { recursive: true, force: true });
  }
});
