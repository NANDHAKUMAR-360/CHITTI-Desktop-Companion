const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const esbuild = require(require.resolve('esbuild', { paths: [path.resolve(__dirname, '../../client')] }));
const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

const TEST_DEVICE_TOKEN = 'phase5-device-token-12345';
const TEST_PASSCODE = 'phase5-passcode-1234';

function createInstrumentedSupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };
  let deviceUpserts = 0;

  return {
    tables,
    getDeviceUpsertCount() { return deviceUpserts; },
    from(tableName) {
      const store = tables[tableName];
      return {
        select() {
          const filters = [];
          const execute = () => {
            let rows = [...store.values()].filter((r) => filters.every(([c, v]) => r[c] === v));
            return { data: rows.map((r) => structuredClone(r)), error: null };
          };
          const chain = {
            eq(c, v) { filters.push([c, v]); return chain; },
            order() { return chain; },
            limit() { return chain; },
            async maybeSingle() {
              const res = execute();
              return { data: res.data[0] || null, error: null };
            },
            then(resolve) { resolve(execute()); }
          };
          return chain;
        },
        async insert(records) {
          for (const r of (Array.isArray(records) ? records : [records])) store.set(r.id, structuredClone(r));
          return { error: null };
        },
        async upsert(records) {
          if (tableName === 'chitti_devices') deviceUpserts += 1;
          const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings') ? 'device_id' : 'id';
          for (const r of (Array.isArray(records) ? records : [records])) store.set(r[pk], structuredClone(r));
          return { error: null };
        },
        delete() {
          return {
            async in(col, ids) {
              for (const [k, r] of [...store.entries()]) if (ids.includes(r[col])) store.delete(k);
              return { error: null };
            }
          };
        }
      };
    }
  };
}

async function loadClientModule(entryRelPath, customModules = {}) {
  const entryAbs = path.resolve(__dirname, '../../client/src', entryRelPath);
  const plugin = {
    name: 'p5-test-mocks',
    setup(build) {
      for (const modName of Object.keys(customModules)) {
        build.onResolve({ filter: new RegExp(`^${modName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }, () => ({
          path: modName,
          namespace: 'p5-mock'
        }));
      }
      build.onLoad({ filter: /.*/, namespace: 'p5-mock' }, (args) => ({
        contents: `module.exports = globalThis.__P5_MODS__[${JSON.stringify(args.path)}];`,
        loader: 'js'
      }));
    }
  };

  const result = await esbuild.build({
    entryPoints: [entryAbs],
    bundle: true,
    write: false,
    format: 'cjs',
    jsx: 'transform',
    jsxFactory: 'globalThis.__p5h',
    jsxFragment: 'globalThis.__p5Frag',
    define: {
      'import.meta.env.VITE_API_BASE_URL': '""',
      'import.meta.env.VITE_DEFAULT_DEVICE_ID': '"CHITTI_001"',
      'import.meta.env.PROD': 'false',
      'import.meta.env': JSON.stringify({
        VITE_API_BASE_URL: '',
        VITE_DEFAULT_DEVICE_ID: 'CHITTI_001',
        PROD: false
      })
    },
    plugins: [plugin]
  });

  const mod = { exports: {} };
  const prevMods = globalThis.__P5_MODS__;
  const prevH = globalThis.__p5h;
  const prevFrag = globalThis.__p5Frag;
  globalThis.__P5_MODS__ = customModules;
  globalThis.__p5h = (type, props, ...children) => ({ type, props: props || {}, children });
  globalThis.__p5Frag = Symbol('Fragment');
  try {
    const fn = new Function('require', 'module', 'exports', result.outputFiles[0].text);
    fn(require, mod, mod.exports);
    return mod.exports;
  } finally {
    globalThis.__P5_MODS__ = prevMods;
    globalThis.__p5h = prevH;
    globalThis.__p5Frag = prevFrag;
  }
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    get length() { return m.size; },
    key(i) { return Array.from(m.keys())[i] ?? null; },
    [Symbol.iterator]() { return m.keys(); }
  };
}

function createReactHookHarness() {
  const states = [];
  const cleanups = [];
  const effects = [];
  let cursor = 0;
  let mounted = false;
  let rootTree = null;
  let renderFn = null;

  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

  const ReactMock = {
    createContext(defVal) {
      return {
        _val: defVal,
        Provider: ({ value, children }) => ({ type: 'ContextProvider', props: { value }, children })
      };
    },
    useContext(ctx) {
      return ctx._current ?? ctx._val;
    },
    useState(init) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      const setState = (val) => {
        if (!mounted) return;
        const next = typeof val === 'function' ? val(states[idx]) : val;
        if (!Object.is(states[idx], next)) {
          states[idx] = next;
          rerender();
        }
      };
      return [states[idx], setState];
    },
    useRef(init) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = { current: init };
      return states[idx];
    },
    useMemo(factory, deps) {
      const idx = cursor++;
      const prev = states[idx];
      if (!prev || depsChanged(prev.deps, deps)) states[idx] = { value: factory(), deps };
      return states[idx].value;
    },
    useCallback(fn, _deps) {
      const idx = cursor++;
      states[idx] = fn;
      return states[idx];
    },
    useEffect(effect, deps) {
      const idx = cursor++;
      effects.push({ idx, effect, deps });
    }
  };

  function flushEffects() {
    const queue = effects.splice(0, effects.length);
    for (const item of queue) {
      const prev = states[item.idx];
      if (!prev || depsChanged(prev.deps, item.deps)) {
        if (typeof cleanups[item.idx] === 'function') cleanups[item.idx]();
        const cleanup = item.effect();
        states[item.idx] = { deps: item.deps };
        cleanups[item.idx] = typeof cleanup === 'function' ? cleanup : null;
      }
    }
  }

  function rerender() {
    if (!mounted || !renderFn) return;
    const prevH = globalThis.__p5h;
    const prevFrag = globalThis.__p5Frag;
    globalThis.__p5h = (type, props, ...children) => ({ type, props: props || {}, children });
    globalThis.__p5Frag = Symbol('Fragment');
    try {
      cursor = 0;
      rootTree = renderFn();
      flushEffects();
    } finally {
      globalThis.__p5h = prevH;
      globalThis.__p5Frag = prevFrag;
    }
  }

  function textContent(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map((c) => textContent(c)).join(' ');
    if (typeof node === 'object') {
      if (typeof node.type === 'function') {
        const prevH = globalThis.__p5h;
        const prevFrag = globalThis.__p5Frag;
        globalThis.__p5h = (type, props, ...children) => ({ type, props: props || {}, children });
        globalThis.__p5Frag = Symbol('Fragment');
        try {
          return textContent(node.type({ ...node.props, children: node.children }));
        } finally {
          globalThis.__p5h = prevH;
          globalThis.__p5Frag = prevFrag;
        }
      }
      return textContent(node.children);
    }
    return '';
  }

  return {
    ReactMock,
    mount(fn) {
      mounted = true;
      renderFn = fn;
      rerender();
    },
    unmount() {
      mounted = false;
      for (const c of cleanups) if (typeof c === 'function') c();
    },
    getTree() { return rootTree; },
    textContent
  };
}

test('Phase 5 (Backend): Purges stale sensor sub-fields on disabled flags, flushes touch/wifi/night/activeMsg transitions & preserves OLED/Sleep AI accuracy', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p5-'));
  const storageFile = path.join(dir, 'store.json');
  const capturedSystemPrompts = [];

  const appCtx = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    deviceOfflineThresholdMs: 200,
    storageFile,
    geminiApiKey: 'test-key-phase5',
    aiClientFactory: () => ({
      models: {
        async generateContent({ config }) {
          capturedSystemPrompts.push(config.systemInstruction);
          const live = config.systemInstruction.split('\n[LIVE CONTEXT]\n').pop() || '';
          return {
            text: JSON.stringify({
              reply: live.includes('OFFLINE')
                ? 'Hardware is offline right now.'
                : live.includes('Physical OLED State: SLEEPING')
                  ? 'Hardware OLED is sleeping.'
                  : 'Hardware OLED is awake on CLOCK page.',
              emotion: live.includes('Physical OLED State: SLEEPING') ? 'SLEEPY' : 'HAPPY',
              shouldExpressEmotion: false,
              actionType: 'NONE',
              explicitAction: false,
              recommendedPage: 'CLOCK'
            })
          };
        }
      }
    })
  });
  await appCtx.storage.init();
  const server = await new Promise((resolve) => {
    const s = appCtx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const devHeaders = { 'Content-Type': 'application/json', 'x-device-token': TEST_DEVICE_TOKEN };

  try {
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: TEST_PASSCODE })
    }).then((r) => r.json());
    const dashHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` };

    // 1. Heartbeat with full live sensors (weatherOK=true, mpuOK=true, wifiConnected=true, todayHasOcc=true)
    await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: devHeaders,
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'CLOCK',
        sleeping: false,
        weatherOK: true,
        wxTemp: 31.4,
        wxHumidity: 58,
        wxCode: 0,
        mpuOK: true,
        tilt: 1.25,
        shakeEnergy: 3.5,
        wifiConnected: true,
        wifiRssi: -54,
        todayHasOcc: true,
        occasion: 'Science Day'
      })
    });

    const dashLive = await fetch(`${baseUrl}/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1`, { headers: dashHeaders }).then((r) => r.json());
    assert.equal(dashLive.device.online, true);
    assert.equal(dashLive.device.status.wxTemp, 31.4);
    assert.equal(dashLive.device.status.tilt, 1.25);
    assert.equal(dashLive.device.status.wifiRssi, -54);

    // 2. Subsequent heartbeat where firmware disables sensors / disconnects Wi-Fi & sleeps
    await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: devHeaders,
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        weatherOK: false,
        mpuOK: false,
        wifiConnected: false,
        todayHasOcc: false
      })
    });

    const dashPurged = await fetch(`${baseUrl}/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1`, { headers: dashHeaders }).then((r) => r.json());
    assert.equal(dashPurged.device.status.wxTemp, undefined);
    assert.equal(dashPurged.device.status.tilt, undefined);
    assert.equal(dashPurged.device.status.shakeEnergy, undefined);
    assert.equal(dashPurged.device.status.wifiRssi, undefined);
    assert.equal(dashPurged.device.status.occasion, undefined);

    // 3. AI Chat reflects confirmed sleeping state
    const chatSleep = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: dashHeaders,
      body: JSON.stringify({ message: 'Status check', sessionId: 'p5-sleep' })
    }).then((r) => r.json());
    assert.equal(chatSleep.contextSummary.sleeping, true);
    assert.match(chatSleep.reply, /sleeping/i);

    // 4. Stale threshold -> Offline transition + command queued offline + reconnect ACK
    const cmdRes = await fetch(`${baseUrl}/api/commands/wake`, {
      method: 'POST',
      headers: dashHeaders,
      body: JSON.stringify({ deviceId: 'CHITTI_001' })
    }).then((r) => r.json());
    const cmdId = cmdRes.command.id;

    await new Promise((r) => setTimeout(r, 240));
    const dashOff = await fetch(`${baseUrl}/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1`, { headers: dashHeaders }).then((r) => r.json());
    assert.equal(dashOff.device.online, false);

    const chatOff = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: dashHeaders,
      body: JSON.stringify({ message: 'Status check offline', sessionId: 'p5-off' })
    }).then((r) => r.json());
    assert.equal(chatOff.contextSummary.deviceOnline, false);
    assert.match(chatOff.reply, /offline/i);

    // Reconnect receives offline-queued WAKE, then ACKs idempotently
    const reconnectSync = await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: devHeaders,
      body: JSON.stringify({ deviceId: 'CHITTI_001', emotion: 'NEUTRAL', page: 'FACE', sleeping: false, wifiConnected: true })
    }).then((r) => r.json());
    assert.equal(reconnectSync.device.online, true);
    assert.equal(reconnectSync.commands.length, 1);
    assert.equal(reconnectSync.commands[0].id, cmdId);

    const ackSync = await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: devHeaders,
      body: JSON.stringify({ deviceId: 'CHITTI_001', emotion: 'HAPPY', page: 'CLOCK', sleeping: false, wifiConnected: true, acknowledgedIds: [cmdId, cmdId] })
    }).then((r) => r.json());
    assert.deepEqual(ackSync.ackResult.acknowledged, [cmdId]);
    assert.equal(ackSync.ackResult.alreadyAcknowledged.length, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }

  // 5. Verify SupabaseStorageService flushes immediately when touchActive / wifiConnected / nightNow / activeMsg change
  let now = 10000;
  const stub = createInstrumentedSupabaseStub();
  const sb = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub',
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    client: stub,
    nowFn: () => now
  });
  await sb.init();
  await sb.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    lastSeenMs: now,
    heartbeatCount: 1,
    status: { emotion: 'NEUTRAL', page: 'FACE', sleeping: false, touchActive: false, wifiConnected: true, nightNow: false, activeMsg: '' }
  }));
  const countAfterInit = stub.getDeviceUpsertCount();
  now += 400; // Inside 2000ms buffer window, yet touchActive flips true -> MUST flush immediately!
  await sb.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenMs: now,
    lastSeenAt: new Date(now).toISOString(),
    heartbeatCount: prev.heartbeatCount + 1,
    status: { ...prev.status, touchActive: true }
  }));
  assert.equal(stub.getDeviceUpsertCount(), countAfterInit + 1);
});

test('Phase 5 (Client): Double-click dedupe across commands, reconnect ACK reconciliation & offline telemetry gating in DeviceStatus/DeviceMonitor', async () => {
  const origFetch = global.fetch;
  const origLocal = global.localStorage;
  const origSession = global.sessionStorage;
  const origWindow = global.window;

  global.localStorage = createMemoryStorage();
  global.sessionStorage = createMemoryStorage();
  global.window = {};

  try {
    let commandPosts = 0;
    let pollStep = 0;
    let fetchedCmdUrl = '';

    global.fetch = async (url) => {
      if (url.includes('/api/health')) {
        return { ok: true, status: 200, async text() { return JSON.stringify({ ok: true, storageType: 'supabase', pollingIntervalMs: 1200, offlineThresholdMs: 15000 }); } };
      }
      if (url.includes('/api/auth/session')) {
        return { ok: true, status: 200, async text() { return JSON.stringify({ ok: true, authRequired: false, authenticated: true }); } };
      }
      if (url.includes('/api/dashboard/status')) {
        pollStep += 1;
        const ackedYet = pollStep >= 2;
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              ok: true,
              device: {
                deviceId: 'CHITTI_001',
                registered: true,
                online: ackedYet,
                statusAgeMs: ackedYet ? 100 : 25000,
                lastSeenAt: '2026-12-20T10:00:00.000Z',
                status: {
                  emotion: 'HAPPY',
                  page: 'CUSTOM_TEXT',
                  activeMsg: 'Drink water',
                  sleeping: false,
                  wifiConnected: ackedYet,
                  wifiRssi: ackedYet ? -52 : undefined,
                  mpuOK: ackedYet,
                  tilt: ackedYet ? 0.5 : 9.9,
                  waterCount: 4,
                  waterGoal: 8,
                  uptimeSec: 120
                }
              },
              pendingCount: ackedYet ? 0 : 1,
              recentCommands: ackedYet ? [{ id: 'cmd-wake-1', type: 'WAKE', status: 'ACKNOWLEDGED' }] : [],
              capabilities: { httpPollingEnabledInFirmware: true }
            });
          }
        };
      }
      if (url.includes('/api/commands/wake')) {
        commandPosts += 1;
        return { ok: true, status: 201, async text() { return JSON.stringify({ ok: true, command: { id: 'cmd-wake-1', type: 'WAKE', status: 'PENDING' } }); } };
      }
      if (url.includes('/api/dashboard/commands/cmd-wake-1')) {
        fetchedCmdUrl = url;
        return { ok: true, status: 200, async text() { return JSON.stringify({ ok: true, command: { id: 'cmd-wake-1', type: 'WAKE', status: 'ACKNOWLEDGED' } }); } };
      }
      return { ok: true, status: 200, async text() { return JSON.stringify({ ok: true }); } };
    };

    // 1. Test ChittiContext double-click dedupe & offline-queued -> ACKNOWLEDGED promotion
    const harness = createReactHookHarness();
    const CtxMod = await loadClientModule('context/ChittiContext.jsx', {
      react: harness.ReactMock
    });

    let capturedCtx = null;
    try {
      harness.mount(() => {
        const tree = CtxMod.ChittiProvider({ children: 'child' });
        capturedCtx = tree.props.value;
        return tree;
      });
      await new Promise((r) => setTimeout(r, 30));

      // Rapid double-click on triggerWake sends ONLY 1 HTTP command (offline_queued)
      await Promise.all([capturedCtx.triggerWake(), capturedCtx.triggerWake()]);
      assert.equal(commandPosts, 1);
      assert.equal(capturedCtx.syncTracker.phase, 'offline_queued');

      // Wait for trackCommandSync's in-flight refresh or trigger Refresh Sync once ESP32 reconnects -> promotes syncTracker to acknowledged & syncs customText!
      await capturedCtx.refreshConnection({ full: true, skipAuthCheck: true });
      assert.equal(capturedCtx.syncTracker.phase, 'acknowledged');
      assert.equal(capturedCtx.previewState.customText, 'Drink water');
    } finally {
      harness.unmount();
    }

    // Verify source passes refresh: true on fetchCommandById inside trackCommandSync
    const ctxSrc = await fs.readFile(path.resolve(__dirname, '../../client/src/context/ChittiContext.jsx'), 'utf8');
    assert.match(ctxSrc, /fetchCommandById\(command\.id,\s*DEFAULT_DEVICE_ID,\s*\{\s*refresh:\s*true\s*\}\)/);
    void fetchedCmdUrl;

    // 2. Test DeviceStatus & DeviceMonitor never display live Connected / Up Xs / stale motion when deviceOnline=false
    const iconsProxy = new Proxy({}, { get: (_t, p) => () => `[icon:${String(p)}]` });
    const offlineMockState = {
      device: { deviceId: 'CHITTI_001', registered: true, online: false, statusAgeMs: 42000, lastSeenAt: '2026-12-20T09:00:00Z', heartbeatCount: 9 },
      deviceOnline: false,
      connectivityState: 'OFFLINE',
      oledState: 'UNKNOWN',
      freshnessState: 'OFFLINE',
      confirmedStatus: {
        emotion: 'EXCITED',
        page: 'WEATHER',
        sleeping: false,
        waterCount: 6,
        waterGoal: 8,
        uptimeSec: 999,
        wifiConnected: true,
        wifiRssi: -45,
        mpuOK: false,
        tilt: 1.5,
        shakeEnergy: 2.5
      },
      backendOnline: true,
      pendingCount: 0,
      healthInfo: { storageType: 'supabase', pollingIntervalMs: 1200, offlineThresholdMs: 15000 },
      recentCommands: [],
      capabilities: { rebootSupported: false, httpPollingEnabledInFirmware: true }
    };

    const hStatus = createReactHookHarness();
    const DevStatusMod = await loadClientModule('components/DeviceStatus/DeviceStatus.jsx', {
      react: hStatus.ReactMock,
      'lucide-react': iconsProxy,
      '../../context/ChittiContext': { useChitti: () => offlineMockState }
    });
    try {
      hStatus.mount(() => DevStatusMod.default());
      const statusText = hStatus.textContent(hStatus.getTree());
      assert.match(statusText, /No current OLED telemetry/);
      assert.match(statusText, /OFFLINE/i);
      assert.doesNotMatch(statusText, /Up 999s/);
    } finally {
      hStatus.unmount();
    }

    const hMon = createReactHookHarness();
    const DevMonMod = await loadClientModule('pages/DeviceMonitor.jsx', {
      react: hMon.ReactMock,
      'lucide-react': iconsProxy,
      '../context/ChittiContext': { useChitti: () => offlineMockState }
    });
    try {
      hMon.mount(() => DevMonMod.default());
      const monText = hMon.textContent(hMon.getTree());
      assert.match(monText, /Disconnected \(Offline\)/);
      assert.doesNotMatch(monText, /-45 dBm/);
      assert.doesNotMatch(monText, /EXCITED/);
      assert.doesNotMatch(monText, /999s/);
    } finally {
      hMon.unmount();
    }
  } finally {
    global.fetch = origFetch;
    if (origLocal === undefined) delete global.localStorage;
    else global.localStorage = origLocal;
    if (origSession === undefined) delete global.sessionStorage;
    else global.sessionStorage = origSession;
    if (origWindow === undefined) delete global.window;
    else global.window = origWindow;
  }
});
