const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { createApp } = require('../src/app');
const { applyHttpServerTimeouts } = require('../src/server');
const { loadConfig } = require('../src/config/config');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

const TEST_DEVICE_TOKEN = 'stage11-device-token-1234567890';
const TEST_PASSCODE = 'stage11-passcode-1234';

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
    wifiRssi: -55,
    mpuOK: true,
    touchActive: false,
    tilt: 0.03,
    shakeEnergy: 0.1,
    todayHasOcc: false,
    occasion: '',
    activeMsg: '',
    firmwareVersion: '4.3.0',
    uptimeSec: 240,
    freeHeap: 205000,
    minFreeHeap: 185000,
    lastInteractionMs: 500,
    weatherStackMinFree: 9200,
    loopStackMinFree: 4600,
    acknowledgedIds: [],
    ...overrides
  };
}

function createDeviceStubClient() {
  const devices = new Map();
  let pausedGate = null;

  return {
    devices,
    armPauseOnNextSelect() {
      let releaseFn;
      const gate = new Promise((resolve) => {
        releaseFn = resolve;
      });
      let enteredFn;
      const entered = new Promise((resolve) => {
        enteredFn = resolve;
      });
      pausedGate = { gate, enteredFn };
      return { entered, release: releaseFn };
    },
    from(tableName) {
      if (tableName !== 'chitti_devices') {
        throw new Error(`Unexpected table ${tableName}`);
      }
      return {
        select() {
          let targetId = null;
          const chain = {
            eq(col, val) {
              if (col === 'device_id') targetId = val;
              return chain;
            },
            limit() {
              return Promise.resolve({ data: [...devices.values()].slice(0, 1), error: null });
            },
            async maybeSingle() {
              const row = targetId ? devices.get(targetId) || null : null;
              const snapshot = row ? structuredClone(row) : null;
              if (pausedGate) {
                const currentPause = pausedGate;
                pausedGate = null;
                currentPause.enteredFn();
                await currentPause.gate;
              }
              return { data: snapshot, error: null };
            }
          };
          return chain;
        },
        async upsert(record) {
          devices.set(record.device_id, structuredClone(record));
          return { error: null };
        }
      };
    }
  };
}

async function startTestApp(overrides = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s11-'));
  const storageFile = path.join(tmpDir, 'store.json');
  const { app, storage, config } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    storageFile,
    ...overrides
  });
  await storage.init();

  const server = applyHttpServerTimeouts(
    await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    })
  );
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

  async function close() {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  return { server, req, config, close };
}

test('Stage 11.1: HTTP server keep-alive timeouts exceed reverse-proxy idle defaults', async () => {
  const srv = await startTestApp();
  try {
    assert.equal(srv.server.keepAliveTimeout, 65000);
    assert.equal(srv.server.headersTimeout, 66000);
    assert.equal(srv.server.requestTimeout, 30000);

    const mockServer = { keepAliveTimeout: 5000, headersTimeout: 60000, requestTimeout: 300000 };
    applyHttpServerTimeouts(mockServer, { keepAliveTimeoutMs: 70000, headersTimeoutMs: 71000, requestTimeoutMs: 45000 });
    assert.equal(mockServer.keepAliveTimeout, 70000);
    assert.equal(mockServer.headersTimeout, 71000);
    assert.equal(mockServer.requestTimeout, 45000);
  } finally {
    await srv.close();
  }
});

test('Stage 11.1: Cloud WAN polling cadence and local LAN defaults preserve API contracts', async () => {
  const localCfg = loadConfig();
  assert.equal(localCfg.pollingIntervalMs, 350);
  assert.equal(localCfg.deviceOfflineThresholdMs, 10000);

  const cloudSrv = await startTestApp({
    pollingIntervalMs: 1200,
    deviceOfflineThresholdMs: 15000
  });
  try {
    const health = await cloudSrv.req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.pollingIntervalMs, 1200);
    assert.equal(health.data.offlineThresholdMs, 15000);

    const sync = await cloudSrv.req('POST', '/api/device/sync', {
      headers: { 'x-device-token': TEST_DEVICE_TOKEN },
      body: makeEsp32SyncBody()
    });
    assert.equal(sync.status, 200);
    assert.equal(sync.data.ok, true);
    assert.equal(sync.data.pollingIntervalMs, 1200);
    assert.deepEqual(sync.data.commands, []);
  } finally {
    await cloudSrv.close();
  }
});

test('Stage 11.1: Simultaneous Mobile and Laptop dashboard sessions share unified live state', async () => {
  const srv = await startTestApp({
    pollingIntervalMs: 1200,
    deviceOfflineThresholdMs: 15000
  });
  try {
    const mobileLogin = await srv.req('POST', '/api/auth/login', {
      body: { passcode: TEST_PASSCODE }
    });
    const laptopLogin = await srv.req('POST', '/api/auth/login', {
      body: { passcode: TEST_PASSCODE }
    });
    assert.equal(mobileLogin.status, 200);
    assert.equal(laptopLogin.status, 200);
    assert.ok(mobileLogin.data.token);
    assert.ok(laptopLogin.data.token);

    const mobileHeaders = { Authorization: `Bearer ${mobileLogin.data.token}` };
    const laptopHeaders = { Authorization: `Bearer ${laptopLogin.data.token}` };
    const deviceHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    // Initial ESP32 heartbeat comes online directly to backend
    const initialSync = await srv.req('POST', '/api/device/sync', {
      headers: deviceHeaders,
      body: makeEsp32SyncBody({ emotion: 'NEUTRAL' })
    });
    assert.equal(initialSync.status, 200);

    // Mobile sends HAPPY emotion
    const mobileCmd = await srv.req('POST', '/api/commands/emotion', {
      headers: mobileHeaders,
      body: { emotion: 'HAPPY', durationMs: 3000, priority: 2, wakeIfSleeping: true }
    });
    assert.equal(mobileCmd.status, 201);

    // Laptop sees the pending/queued state before delivery and still stays authenticated
    const laptopStatusBefore = await srv.req('GET', '/api/dashboard/status', {
      headers: laptopHeaders
    });
    assert.equal(laptopStatusBefore.status, 200);
    assert.equal(laptopStatusBefore.data.device.online, true);
    assert.equal(laptopStatusBefore.data.pendingCount, 1);

    // ESP32 polls and receives Mobile's command (PENDING -> DELIVERED)
    const poll1 = await srv.req('POST', '/api/device/sync', {
      headers: deviceHeaders,
      body: makeEsp32SyncBody({ emotion: 'NEUTRAL' })
    });
    assert.equal(poll1.status, 200);
    assert.equal(poll1.data.commands.length, 1);
    assert.equal(poll1.data.commands[0].id, mobileCmd.data.command.id);
    assert.equal(poll1.data.commands[0].payload.emotion, 'HAPPY');

    // ESP32 acknowledges Mobile's command while Laptop dispatches CURIOUS
    const ack1 = await srv.req('POST', '/api/device/sync', {
      headers: deviceHeaders,
      body: makeEsp32SyncBody({
        emotion: 'HAPPY',
        acknowledgedIds: [mobileCmd.data.command.id]
      })
    });
    assert.equal(ack1.status, 200);
    assert.deepEqual(ack1.data.ackResult.acknowledged, [mobileCmd.data.command.id]);

    const laptopCmd = await srv.req('POST', '/api/commands/emotion', {
      headers: laptopHeaders,
      body: { emotion: 'CURIOUS', durationMs: 2500, priority: 2, wakeIfSleeping: true }
    });
    assert.equal(laptopCmd.status, 201);

    // Both Mobile and Laptop see HAPPY hardware state and Laptop's pending command
    const mobileStatus = await srv.req('GET', '/api/dashboard/status', {
      headers: mobileHeaders
    });
    const laptopStatus = await srv.req('GET', '/api/dashboard/status', {
      headers: laptopHeaders
    });
    assert.equal(mobileStatus.status, 200);
    assert.equal(laptopStatus.status, 200);
    assert.equal(mobileStatus.data.device.status.emotion, 'HAPPY');
    assert.equal(laptopStatus.data.device.status.emotion, 'HAPPY');
    assert.equal(
      mobileStatus.data.recentCommands.some((c) => c.id === mobileCmd.data.command.id && c.status === 'ACKNOWLEDGED'),
      true
    );
    assert.equal(mobileStatus.data.pendingCount, 1);
    assert.equal(laptopStatus.data.pendingCount, 1);
  } finally {
    await srv.close();
  }
});

test('Stage 11.1: Buffered same-instance heartbeats are not overwritten by refresh reads', async () => {
  const stub = createDeviceStubClient();
  let fakeNow = 10000;
  const activeStorage = new SupabaseStorageService({
    client: stub,
    logger: { info() {}, warn() {}, error() {} },
    nowFn: () => fakeNow,
    cacheTtls: { deviceMs: 1500, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 }
  });
  await activeStorage.init();

  // First heartbeat flushes immediately to Supabase at t=10000
  await activeStorage.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: new Date(fakeNow).toISOString(),
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: 1,
    status: { emotion: 'NEUTRAL', uptimeSec: 10 }
  }));
  assert.equal(stub.devices.get('CHITTI_001').heartbeat_count, 1);

  // Second heartbeat 1200ms later is buffered in memory (< 2000ms flush window)
  fakeNow = 11200;
  await activeStorage.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1
  }));
  // Supabase still holds heartbeat_count=1 while cache holds heartbeat_count=2
  assert.equal(stub.devices.get('CHITTI_001').heartbeat_count, 1);

  // Dashboard refresh:true read on the same instance must NOT roll cache back to count=1
  fakeNow = 11400;
  const refreshed = await activeStorage.getDevice('CHITTI_001', { refresh: true });
  assert.equal(refreshed.heartbeatCount, 2);
  assert.equal(refreshed.lastSeenMs, 11200);

  // Once >=2000ms passes from initial flush, next heartbeat merges cleanly and flushes count=3
  fakeNow = 12300;
  await activeStorage.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1
  }));
  assert.equal(stub.devices.get('CHITTI_001').heartbeat_count, 3);
  assert.equal(stub.devices.get('CHITTI_001').last_seen_ms, 12300);

  // If another backend instance writes an even newer heartbeat while dirty, refresh adopts it
  fakeNow = 12800;
  await activeStorage.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1
  }));
  stub.devices.set('CHITTI_001', {
    ...stub.devices.get('CHITTI_001'),
    last_seen_ms: 15000,
    last_seen_at: new Date(15000).toISOString(),
    heartbeat_count: 8
  });
  const adopted = await activeStorage.getDevice('CHITTI_001', { refresh: true });
  assert.equal(adopted.heartbeatCount, 8);
  assert.equal(adopted.lastSeenMs, 15000);
});

test('Stage 11.1: Overlapping paused getDevice(refresh:true) cannot overwrite a flushed upsertDevice cache update', async () => {
  const stub = createDeviceStubClient();
  let fakeNow = 10000;
  const storage = new SupabaseStorageService({
    client: stub,
    logger: { info() {}, warn() {}, error() {} },
    nowFn: () => fakeNow,
    cacheTtls: { deviceMs: 1500, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 }
  });
  await storage.init();

  // Seed initial flushed state (heartbeatCount: 1, emotion: NEUTRAL)
  await storage.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: new Date(fakeNow).toISOString(),
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: 1,
    status: { emotion: 'NEUTRAL', uptimeSec: 10 }
  }));
  assert.equal(stub.devices.get('CHITTI_001').heartbeat_count, 1);

  // Start getDevice({ refresh: true }) and pause its remote read after capturing stale DB snapshot
  fakeNow = 10400;
  const pauseCtrl = stub.armPauseOnNextSelect();
  const staleRefreshPromise = storage.getDevice('CHITTI_001', { refresh: true });
  await pauseCtrl.entered;

  // Execute overlapping upsertDevice() with a significant change so it flushes to Supabase
  // and clears dirtyDevices before the earlier refresh resolves
  fakeNow = 10500;
  const flushed = await storage.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1,
    status: { ...prev.status, emotion: 'HAPPY', uptimeSec: 15 }
  }));
  assert.equal(flushed.heartbeatCount, 2);
  assert.equal(flushed.status.emotion, 'HAPPY');
  assert.equal(stub.devices.get('CHITTI_001').heartbeat_count, 2);

  // Release the paused remote read so it resolves with stale heartbeat_count: 1 / NEUTRAL
  fakeNow = 10600;
  pauseCtrl.release();
  const refreshResult = await staleRefreshPromise;

  // Cache must still retain the newer flushed record rather than regressing to stale snapshot
  const cachedAfter = await storage.getDevice('CHITTI_001');
  assert.equal(refreshResult.heartbeatCount, 2);
  assert.equal(refreshResult.status.emotion, 'HAPPY');
  assert.equal(cachedAfter.heartbeatCount, 2);
  assert.equal(cachedAfter.lastSeenMs, 10500);
  assert.equal(cachedAfter.status.emotion, 'HAPPY');
  assert.equal(cachedAfter.status.uptimeSec, 15);
});
