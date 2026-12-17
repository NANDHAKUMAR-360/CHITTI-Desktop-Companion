const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { VALID_EMOTIONS } = require('../src/utils/validators');

const TEST_DEVICE_TOKEN = 'test-stage43-device-token-123456';
const TEST_PASSCODE = 'stage43-passcode-123';

async function startPerfServer(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s43-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage, config } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    pollingIntervalMs: 350,
    deviceOfflineThresholdMs: overrides.deviceOfflineThresholdMs || 1200,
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
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    const elapsedMs = performance.now() - t0;
    return { status: res.status, data, elapsedMs };
  }

  async function login() {
    const r = await req('POST', '/api/auth/login', { body: { passcode: TEST_PASSCODE } });
    assert.equal(r.status, 200);
    return r.data.token;
  }

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { req, login, config, storage, close };
}

function makeStatus(emotion = 'NEUTRAL', ackIds = []) {
  return {
    deviceId: 'CHITTI_001',
    emotion,
    page: 'FACE',
    sleeping: false,
    wifiConnected: true,
    wifiRssi: -55,
    mpuOK: true,
    touchActive: false,
    tilt: 0.02,
    shakeEnergy: 0.01,
    firmwareVersion: '4.3.0',
    uptimeSec: 60,
    freeHeap: 230000,
    minFreeHeap: 200000,
    acknowledgedIds: ackIds
  };
}

test('Stage 4.3: Zero HTTP 500 under concurrent dashboard writes, polls, and ESP32 syncs', async () => {
  const srv = await startPerfServer();
  try {
    const token = await srv.login();
    const dashHeaders = { Authorization: `Bearer ${token}` };
    const devHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    const ops = [];
    for (let i = 0; i < 36; i++) {
      const emo = VALID_EMOTIONS[i % VALID_EMOTIONS.length];
      ops.push(srv.req('POST', '/api/commands/emotion', {
        headers: dashHeaders,
        body: { deviceId: 'CHITTI_001', emotion: emo, durationMs: 3000, priority: 2, wakeIfSleeping: true }
      }));
      ops.push(srv.req('GET', '/api/dashboard/status?deviceId=CHITTI_001', { headers: dashHeaders }));
      if (i % 3 === 0) {
        ops.push(srv.req('POST', '/api/device/sync', { headers: devHeaders, body: makeStatus(emo) }));
      }
    }

    const results = await Promise.all(ops);
    const serverErrors = results.filter((r) => r.status >= 500);
    assert.equal(serverErrors.length, 0);
    for (const r of results) {
      assert.ok(r.status === 200 || r.status === 201, `Unexpected status ${r.status}`);
    }
  } finally {
    await srv.close();
  }
});

test('Stage 4.3: Rapid sequential emotions preserve order, avoid duplicate ACK, and measure sub-150ms creation', async () => {
  const srv = await startPerfServer();
  try {
    const token = await srv.login();
    const dashHeaders = { Authorization: `Bearer ${token}` };
    const devHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    const sequence = ['HAPPY', 'SAD', 'LOVE', 'ANGRY', 'EXCITED'];
    const createLatencies = [];
    const created = [];

    for (const emo of sequence) {
      const res = await srv.req('POST', '/api/commands/emotion', {
        headers: dashHeaders,
        body: { deviceId: 'CHITTI_001', emotion: emo, durationMs: 2500, priority: 2, wakeIfSleeping: true }
      });
      assert.equal(res.status, 201);
      createLatencies.push(res.elapsedMs);
      created.push(res.data.command);
    }

    const avgCreateMs = createLatencies.reduce((a, b) => a + b, 0) / createLatencies.length;
    assert.ok(avgCreateMs < 150, `Expected avgCreateMs < 150ms, got ${avgCreateMs.toFixed(1)}ms`);

    const sync1 = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeStatus('NEUTRAL')
    });
    assert.equal(sync1.status, 200);
    assert.equal(sync1.data.pollingIntervalMs, 350);
    assert.deepEqual(
      sync1.data.commands.map((c) => c.payload.emotion),
      sequence
    );

    const ids = sync1.data.commands.map((c) => c.id);
    const sync2 = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeStatus('EXCITED', ids)
    });
    assert.equal(sync2.status, 200);
    assert.equal(sync2.data.ackResult.acknowledged.length, sequence.length);
    assert.equal(sync2.data.commands.length, 0);

    // Re-acknowledging must stay idempotent and zero acknowledged commands reappear as pending
    const sync3 = await srv.req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: makeStatus('EXCITED', ids)
    });
    assert.equal(sync3.data.ackResult.alreadyAcknowledged.length, sequence.length);
    assert.equal(sync3.data.commands.length, 0);

    const dash = await srv.req('GET', '/api/dashboard/status?deviceId=CHITTI_001', { headers: dashHeaders });
    assert.equal(dash.data.pendingCount, 0);
    assert.equal(dash.data.device.status.emotion, 'EXCITED');
  } finally {
    await srv.close();
  }
});

test('Stage 4.3: Invalid command payloads return 4xx instead of 500 across endpoints', async () => {
  const srv = await startPerfServer();
  try {
    const token = await srv.login();
    const dashHeaders = { Authorization: `Bearer ${token}` };

    const badCases = [
      ['/api/commands/emotion', { emotion: 'UNKNOWN_MOOD' }],
      ['/api/commands/emotion', { emotion: 'HAPPY', durationMs: 999999 }],
      ['/api/commands/emotion', { emotion: 'HAPPY', priority: 99 }],
      ['/api/commands/display', { text: '' }],
      ['/api/commands', { type: 'NOT_SUPPORTED', payload: {} }],
      ['/api/commands', { type: 'PAGE', payload: { page: 'INVALID_PAGE' } }]
    ];

    for (const [route, body] of badCases) {
      const r = await srv.req('POST', route, { headers: dashHeaders, body });
      assert.equal(r.status, 400, `Expected 400 for ${route}, got ${r.status}`);
    }
  } finally {
    await srv.close();
  }
});
