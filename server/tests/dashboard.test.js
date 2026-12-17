const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

const TEST_DEVICE_TOKEN = 'test-chitti-device-token-123456';
const TEST_PASSCODE = 'chitti-pass-999';

async function startAuthServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-dash-'));
  const storageFile = path.join(tmpDir, 'store.json');

  const { app, storage } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile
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
    return { status: res.status, data, headers: res.headers };
  }

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { req, close };
}

test('Dashboard auth blocks unauthenticated command/dashboard routes and never exposes DEVICE_TOKEN', async () => {
  const srv = await startAuthServer();
  try {
    const sessBefore = await srv.req('GET', '/api/auth/session');
    assert.equal(sessBefore.status, 200);
    assert.equal(sessBefore.data.authRequired, true);
    assert.equal(sessBefore.data.authenticated, false);

    // Unauthenticated requests to dashboard & commands are rejected
    const unauthDash = await srv.req('GET', '/api/dashboard/status');
    assert.equal(unauthDash.status, 401);

    const unauthCmd = await srv.req('POST', '/api/commands/emotion', {
      body: { emotion: 'HAPPY' }
    });
    assert.equal(unauthCmd.status, 401);

    // DEVICE_TOKEN cannot be used as dashboard session token
    const deviceTokenOnDash = await srv.req('GET', '/api/dashboard/status', {
      headers: { Authorization: `Bearer ${TEST_DEVICE_TOKEN}` }
    });
    assert.equal(deviceTokenOnDash.status, 401);

    // Wrong passcode rejected
    const badLogin = await srv.req('POST', '/api/auth/login', {
      body: { passcode: 'wrong' }
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds and sets session token
    const login = await srv.req('POST', '/api/auth/login', {
      body: { passcode: TEST_PASSCODE }
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.authenticated, true);
    assert.ok(login.data.token);
    assert.equal(JSON.stringify(login.data).includes(TEST_DEVICE_TOKEN), false);

    // Authenticated dashboard status & command creation succeed
    const dashStatus = await srv.req('GET', '/api/dashboard/status', {
      headers: { Authorization: `Bearer ${login.data.token}` }
    });
    assert.equal(dashStatus.status, 200);
    assert.equal(dashStatus.data.capabilities.rebootSupported, false);
    assert.equal(JSON.stringify(dashStatus.data).includes(TEST_DEVICE_TOKEN), false);

    const created = await srv.req('POST', '/api/commands/emotion', {
      headers: { Authorization: `Bearer ${login.data.token}` },
      body: { emotion: 'CURIOUS', durationMs: 2500, priority: 2 }
    });
    assert.equal(created.status, 201);

    const cmdTrack = await srv.req('GET', `/api/dashboard/commands/${created.data.command.id}`, {
      headers: { Authorization: `Bearer ${login.data.token}` }
    });
    assert.equal(cmdTrack.status, 200);
    assert.equal(cmdTrack.data.command.status, 'PENDING');

    // Device sync marks DELIVERED, then ACK marks ACKNOWLEDGED
    const sync1 = await srv.req('POST', '/api/device/sync', {
      headers: { Authorization: `Bearer ${TEST_DEVICE_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        sleeping: false,
        wifiConnected: true,
        waterCount: 0,
        waterGoal: 8,
        uptimeSec: 15
      }
    });
    assert.equal(sync1.status, 200);
    assert.equal(sync1.data.commands.length, 1);

    const trackDelivered = await srv.req('GET', `/api/dashboard/commands/${created.data.command.id}`, {
      headers: { Authorization: `Bearer ${login.data.token}` }
    });
    assert.equal(trackDelivered.data.command.status, 'DELIVERED');

    const sync2 = await srv.req('POST', '/api/device/sync', {
      headers: { Authorization: `Bearer ${TEST_DEVICE_TOKEN}` },
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'CURIOUS',
        sleeping: false,
        wifiConnected: true,
        waterCount: 0,
        waterGoal: 8,
        uptimeSec: 17,
        acknowledgedIds: [created.data.command.id]
      }
    });
    assert.equal(sync2.status, 200);

    const trackAcked = await srv.req('GET', `/api/dashboard/commands/${created.data.command.id}`, {
      headers: { Authorization: `Bearer ${login.data.token}` }
    });
    assert.equal(trackAcked.data.command.status, 'ACKNOWLEDGED');
  } finally {
    await srv.close();
  }
});
