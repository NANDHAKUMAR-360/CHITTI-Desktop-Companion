const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { buildCompanionContext } = require('../src/services/companionContext');
const { startServer } = require('../src/server');

const TEST_DEVICE_TOKEN = 'stability-repair-device-token-123';
const TEST_PASSCODE = 'stability-repair-pass-1234';

function createFaultInjectableSupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };

  const faults = {
    failSelectTable: null,
    failSelectCount: 0,
    failUpdateTable: null,
    failUpdateCount: 0
  };

  const counts = {
    selectDevices: 0,
    updateCommands: 0
  };

  return {
    tables,
    faults,
    counts,
    from(tableName) {
      const store = tables[tableName];
      if (!store) throw new Error(`Unknown table ${tableName}`);
      return {
        select() {
          const filters = [];
          let orderCol = null;
          let asc = true;
          let lim = null;
          const execute = () => {
            if (tableName === 'chitti_devices') counts.selectDevices += 1;
            if (faults.failSelectTable === tableName && faults.failSelectCount > 0) {
              faults.failSelectCount -= 1;
              return { data: null, error: { message: 'Supabase HTTPS request timeout' } };
            }
            let rows = [...store.values()];
            for (const [col, val] of filters) {
              rows = rows.filter((r) => r[col] === val);
            }
            if (orderCol) {
              rows.sort((a, b) => {
                if (a[orderCol] === b[orderCol]) return 0;
                return asc ? (a[orderCol] < b[orderCol] ? -1 : 1) : (a[orderCol] > b[orderCol] ? -1 : 1);
              });
            }
            if (lim !== null) rows = rows.slice(0, lim);
            return { data: rows.map((r) => structuredClone(r)), error: null };
          };
          const chain = {
            eq(col, val) { filters.push([col, val]); return chain; },
            order(col, opts = {}) { orderCol = col; asc = opts.ascending !== false; return chain; },
            limit(n) { lim = n; return chain; },
            async maybeSingle() {
              const res = execute();
              if (res.error) return res;
              return { data: res.data[0] || null, error: null };
            },
            then(resolve) { resolve(execute()); }
          };
          return chain;
        },
        async insert(records) {
          const list = Array.isArray(records) ? records : [records];
          for (const r of list) store.set(r.id, structuredClone(r));
          return { error: null };
        },
        async upsert(records) {
          const list = Array.isArray(records) ? records : [records];
          const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings')
            ? 'device_id'
            : 'id';
          for (const r of list) store.set(r[pk], structuredClone(r));
          return { error: null };
        },
        update(patch) {
          const eqs = [], ins = [], neqs = [];
          const exec = () => {
            if (tableName === 'chitti_commands') counts.updateCommands += 1;
            if (faults.failUpdateTable === tableName && faults.failUpdateCount > 0) {
              faults.failUpdateCount -= 1;
              return { error: { message: 'Temporary Supabase update timeout' } };
            }
            for (const [key, row] of [...store.entries()]) {
              if (
                eqs.every(([c, v]) => row[c] === v) &&
                ins.every(([c, vs]) => vs.includes(row[c])) &&
                neqs.every(([c, v]) => row[c] !== v)
              ) {
                store.set(key, { ...row, ...structuredClone(patch) });
              }
            }
            return { error: null };
          };
          const chain = {
            eq(c, v) { eqs.push([c, v]); return chain; },
            in(c, vs) { ins.push([c, [...vs]]); return chain; },
            neq(c, v) { neqs.push([c, v]); return chain; },
            then(resolve) { resolve(exec()); }
          };
          return chain;
        },
        delete() {
          return {
            async in(col, ids) {
              for (const [key, row] of [...store.entries()]) {
                if (ids.includes(row[col])) store.delete(key);
              }
              return { error: null };
            }
          };
        }
      };
    }
  };
}

test('Stability 1 & 14: Initial scheduler transient DB failure does not crash server startup', async () => {
  const os = require('node:os');
  const tmpFile = path.join(os.tmpdir(), `chitti-boot-${Date.now()}.json`);
  const prevEnv = {
    PORT: process.env.PORT,
    DEVICE_TOKEN: process.env.DEVICE_TOKEN,
    DASHBOARD_PASSCODE: process.env.DASHBOARD_PASSCODE,
    STORAGE_BACKEND: process.env.STORAGE_BACKEND,
    STORAGE_FILE: process.env.STORAGE_FILE,
    LOG_LEVEL: process.env.LOG_LEVEL,
    REMINDER_CHECK_INTERVAL_MS: process.env.REMINDER_CHECK_INTERVAL_MS
  };

  process.env.PORT = '0';
  process.env.DEVICE_TOKEN = TEST_DEVICE_TOKEN;
  process.env.DASHBOARD_PASSCODE = TEST_PASSCODE;
  process.env.STORAGE_BACKEND = 'json';
  process.env.STORAGE_FILE = tmpFile;
  process.env.LOG_LEVEL = 'error';
  process.env.REMINDER_CHECK_INTERVAL_MS = '60000';

  const origRead = fs.promises.readFile;
  let readCalls = 0;
  fs.promises.readFile = async (...args) => {
    if (String(args[0]).includes('chitti-boot-')) {
      readCalls += 1;
      if (readCalls === 2) {
        throw new Error('Simulated startup scheduler read timeout');
      }
    }
    return origRead(...args);
  };

  let server;
  try {
    server = await startServer();
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.status, 'healthy');
  } finally {
    fs.promises.readFile = origRead;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});

test('Stability 2..8, 11..14: Supabase failures, heartbeat sync/timeout/stale/reconnect, ?refresh=1, AI context freshness & failed ACK recovery', async () => {
  const stub = createFaultInjectableSupabaseStub();
  const warnings = [];
  const logger = {
    info() {},
    warn(msg, meta) { warnings.push({ msg, meta }); },
    error() {},
    debug() {}
  };
  let fakeNow = 500000;

  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => fakeNow
  });
  await storage.init();

  const { app, deviceService, scheduleService, commandService, config } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    deviceOfflineThresholdMs: 80,
    storage
  });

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
    return { status: res.status, data: await res.json() };
  }

  try {
    const login = await req('POST', '/api/auth/login', { body: { passcode: TEST_PASSCODE } });
    assert.equal(login.status, 200);
    const dashHeaders = { Authorization: `Bearer ${login.data.token}` };
    const devHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    // 12. Cold-cache DB failure inside buildCompanionContext must NOT fabricate "OFFLINE"
    stub.faults.failSelectTable = 'chitti_devices';
    stub.faults.failSelectCount = 1;
    const coldCtx = await buildCompanionContext({
      deviceId: 'CHITTI_001',
      deviceService,
      scheduleService,
      commandService,
      config
    });
    assert.equal(coldCtx.summary.telemetryUnavailable, true);
    assert.match(coldCtx.contextBlock, /LIVE TELEMETRY UNAVAILABLE/);
    assert.match(coldCtx.contextBlock, /HONESTY GUARD/);

    // 3. Heartbeat success
    const hb1 = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        wifiRssi: -58,
        firmwareVersion: '4.4.0',
        acknowledgedIds: []
      }
    });
    assert.equal(hb1.status, 200);
    assert.equal(hb1.data.device.online, true);
    assert.equal(hb1.data.device.status.emotion, 'HAPPY');

    // 4 & 14. Simulated Supabase timeout during heartbeat flush fails cleanly, then recovers on retry
    fakeNow += 3000;
    stub.faults.failSelectTable = 'chitti_devices';
    stub.faults.failSelectCount = 1;
    const hbTimeout = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'CURIOUS',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(hbTimeout.status, 500);

    // Next heartbeat recovers gracefully without corrupting state
    const hbRecover = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(hbRecover.status, 200);
    assert.equal(hbRecover.data.device.online, true);

    // 8 & 11. Manual Refresh Sync (?refresh=1) & AI Context Freshness after cross-instance remote write
    // Simulate another backend instance writing sleeping=true directly in Supabase inside 2500ms TTL window
    const nowIso = new Date().toISOString();
    stub.tables.chitti_devices.set('CHITTI_001', {
      device_id: 'CHITTI_001',
      first_seen_at: nowIso,
      last_seen_at: nowIso,
      last_seen_ms: Date.now(),
      heartbeat_count: 99,
      status: { emotion: 'SLEEPY', page: 'FACE', sleeping: true, wifiConnected: true, weatherOK: true, wxTemp: 28.5, wxHumidity: 60, wxCode: 0 }
    });

    // Cached poll hits TTL cache while forced ?refresh=1 reads fresh sleeping=true from Supabase
    const cachedPoll = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', { headers: dashHeaders });
    assert.equal(cachedPoll.data.device.status.sleeping, false);

    const manualRefresh = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1', { headers: dashHeaders });
    assert.equal(manualRefresh.status, 200);
    assert.equal(manualRefresh.data.device.status.sleeping, true);
    assert.equal(manualRefresh.data.device.status.emotion, 'SLEEPY');
    assert.equal(manualRefresh.data.device.heartbeatCount, 99);

    // AI Context uses refresh=true too -> sees sleeping=true immediately (even if cache were stale)
    stub.tables.chitti_devices.set('CHITTI_001', {
      device_id: 'CHITTI_001',
      first_seen_at: nowIso,
      last_seen_at: nowIso,
      last_seen_ms: Date.now(),
      heartbeat_count: 100,
      status: { emotion: 'EXCITED', page: 'CLOCK', sleeping: false, wifiConnected: true }
    });
    const aiCtxRes = await req('GET', '/api/ai/context?deviceId=CHITTI_001', { headers: dashHeaders });
    assert.equal(aiCtxRes.status, 200);
    assert.equal(aiCtxRes.data.context.deviceOnline, true);
    assert.equal(aiCtxRes.data.context.sleeping, false);
    assert.equal(aiCtxRes.data.context.emotion, 'EXCITED');
    assert.equal(aiCtxRes.data.context.page, 'CLOCK');

    // 2 & 14. Transient Supabase read failure on non-mutating getDevice falls back to warm cache
    stub.faults.failSelectTable = 'chitti_devices';
    stub.faults.failSelectCount = 1;
    const warmFallback = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1', { headers: dashHeaders });
    assert.equal(warmFallback.status, 200);
    assert.equal(warmFallback.data.device.status.emotion, 'EXCITED');

    // 13 & 14. Failed command acknowledgement preserves DELIVERED, then recovers cleanly
    const cmdRes = await req('POST', '/api/commands/emotion', {
      headers: dashHeaders,
      body: { deviceId: 'CHITTI_001', emotion: 'LOVE' }
    });
    assert.equal(cmdRes.status, 201);
    const cmdId = cmdRes.data.command.id;

    // Deliver command to ESP32
    const deliverRes = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'EXCITED',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(deliverRes.status, 200);
    assert.equal(deliverRes.data.commands[0].id, cmdId);

    // Inject DB update failure during ACK -> sync returns 500, command stays DELIVERED
    stub.faults.failUpdateTable = 'chitti_commands';
    stub.faults.failUpdateCount = 1;
    const failedAckSync = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'LOVE',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: [cmdId]
      }
    });
    assert.equal(failedAckSync.status, 500);
    const midCmd = await req('GET', `/api/dashboard/commands/${cmdId}?deviceId=CHITTI_001&refresh=1`, { headers: dashHeaders });
    assert.equal(midCmd.data.command.status, 'DELIVERED');

    // Retry ACK after DB recovers -> succeeds idempotently as ACKNOWLEDGED
    const okAckSync = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'LOVE',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: [cmdId]
      }
    });
    assert.equal(okAckSync.status, 200);
    assert.deepEqual(okAckSync.data.ackResult.acknowledged, [cmdId]);
    const finalCmd = await req('GET', `/api/dashboard/commands/${cmdId}?deviceId=CHITTI_001&refresh=1`, { headers: dashHeaders });
    assert.equal(finalCmd.data.command.status, 'ACKNOWLEDGED');

    // 5, 6, 7. Stale heartbeat -> offline transition -> device reconnection
    await new Promise((r) => setTimeout(r, 110));
    const offlineCheck = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1', { headers: dashHeaders });
    assert.equal(offlineCheck.status, 200);
    assert.equal(offlineCheck.data.device.online, false);

    const reconnect = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        acknowledgedIds: []
      }
    });
    assert.equal(reconnect.status, 200);
    assert.equal(reconnect.data.device.online, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Stability 8, 9, 10 & Speech Synthesis: Client refresh sync, visibility lifecycle, duplicate poll guard, and utterance error handling', async () => {
  // Exercise client/src/utils/speech.js directly via ESM dynamic import
  const origWindow = global.window;
  const spoken = [];
  let canceledCount = 0;

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = 'en-US';
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  global.window = {
    SpeechSynthesisUtterance: FakeUtterance,
    speechSynthesis: {
      speaking: false,
      paused: false,
      getVoices: () => [{ lang: 'en-US', name: 'Test' }],
      cancel: () => { canceledCount += 1; },
      resume: () => {},
      speak: (utt) => { spoken.push(utt); }
    }
  };

  try {
    const speechUrl = pathToFileURL(path.resolve(__dirname, '../../client/src/utils/speech.js')).href;
    const speechMod = await import(speechUrl);

    // 1. Expected 'interrupted' / 'canceled' events finish cleanly without invoking onError
    let errCalled = false;
    let endCalled = false;
    speechMod.speakText('Hello', {
      lang: 'en-US',
      onEnd: () => { endCalled = true; },
      onError: () => { errCalled = true; }
    });
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(spoken.length, 1);
    spoken[0].onerror({ error: 'interrupted' });
    assert.equal(errCalled, false);
    assert.equal(endCalled, true);

    // 2. Genuine 'synthesis-failed' forwards real Error to onError
    let capturedErr = null;
    speechMod.speakText('Test synthesis failure', {
      lang: 'ta-IN',
      onError: (e) => { capturedErr = e; }
    });
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(spoken.length, 2);
    spoken[1].onerror({ error: 'synthesis-failed' });
    assert.match(capturedErr?.message || '', /synthesis-failed/);
    speechMod.stopSpeaking();
    assert.ok(canceledCount >= 2);
  } finally {
    if (origWindow === undefined) delete global.window;
    else global.window = origWindow;
  }

  // Verify client source contracts for manual Refresh Sync (?refresh=1), visibilitychange resume, and poll streak
  const deviceSvcSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/services/deviceService.js'), 'utf8');
  const ctxSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/context/ChittiContext.jsx'), 'utf8');
  const layoutSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/layouts/DashboardLayout.jsx'), 'utf8');

  assert.match(deviceSvcSrc, /refreshParam = refresh \? '&refresh=1' : ''/);
  assert.match(ctxSrc, /fetchDashboardStatus\(\s*DEFAULT_DEVICE_ID,[\s\S]*refresh:\s*isFull/);
  assert.match(ctxSrc, /document\.addEventListener\('visibilitychange',\s*onVisibilityChange\)/);
  assert.match(ctxSrc, /window\.addEventListener\('focus',\s*onWindowFocus\)/);
  assert.match(ctxSrc, /window\.addEventListener\('online',\s*onNetworkOnline\)/);
  assert.match(ctxSrc, /document\.visibilityState === 'hidden'/);
  assert.match(ctxSrc, /pollFailureStreakRef\.current >= 2/);
  assert.match(layoutSrc, /Refresh Sync Failed/);
  assert.match(layoutSrc, /Sync Complete/);
});
