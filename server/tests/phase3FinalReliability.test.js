const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const esbuild = require(require.resolve('esbuild', { paths: [path.resolve(__dirname, '../../client')] }));
const { createApp } = require('../src/app');
const { createGeminiService, parseModelOutput } = require('../src/services/geminiService');
const { buildCompanionContext } = require('../src/services/companionContext');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };

async function loadClientModule(entryRelPath, customModules = {}) {
  const entryAbs = path.resolve(__dirname, '../../client/src', entryRelPath);
  const plugin = {
    name: 'final-test-mocks',
    setup(build) {
      for (const modName of Object.keys(customModules)) {
        build.onResolve({ filter: new RegExp(`^${modName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }, () => ({
          path: modName,
          namespace: 'final-test-mock'
        }));
      }
      build.onLoad({ filter: /.*/, namespace: 'final-test-mock' }, (args) => ({
        contents: `module.exports = globalThis.__FINAL_TEST_MODS__[${JSON.stringify(args.path)}];`,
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
    jsxFactory: 'globalThis.__fh',
    jsxFragment: 'globalThis.__fFrag',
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

  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const prevMods = globalThis.__FINAL_TEST_MODS__;
  const prevH = globalThis.__fh;
  const prevFrag = globalThis.__fFrag;
  globalThis.__FINAL_TEST_MODS__ = customModules;
  globalThis.__fh = (type, props, ...children) => ({ type, props: props || {}, children });
  globalThis.__fFrag = Symbol('Fragment');
  try {
    const fn = new Function('require', 'module', 'exports', code);
    fn(require, mod, mod.exports);
    return mod.exports;
  } finally {
    globalThis.__FINAL_TEST_MODS__ = prevMods;
    globalThis.__fh = prevH;
    globalThis.__fFrag = prevFrag;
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

function createHookHarness() {
  const states = [];
  const cleanups = [];
  const effects = [];
  let cursor = 0;
  let mounted = false;
  let rootTree = null;
  let renderFn = null;

  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

  const ReactMock = {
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
    const prevH = globalThis.__fh;
    const prevFrag = globalThis.__fFrag;
    globalThis.__fh = (type, props, ...children) => ({ type, props: props || {}, children });
    globalThis.__fFrag = Symbol('Fragment');
    try {
      cursor = 0;
      rootTree = renderFn();
      flushEffects();
    } finally {
      globalThis.__fh = prevH;
      globalThis.__fFrag = prevFrag;
    }
  }

  function findNodes(node, pred, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const n of node) findNodes(n, pred, out);
      return out;
    }
    if (pred(node)) out.push(node);
    if (node.children) findNodes(node.children, pred, out);
    return out;
  }

  return {
    ReactMock,
    mount(fn) {
      mounted = true;
      renderFn = fn;
      rerender();
    },
    rerender,
    unmount() {
      mounted = false;
      for (const c of cleanups) {
        if (typeof c === 'function') c();
      }
    },
    getTree() { return rootTree; },
    findAll(pred) { return findNodes(rootTree, pred); },
    textContent(node) {
      if (node == null || typeof node === 'boolean') return '';
      if (typeof node === 'string' || typeof node === 'number') return String(node);
      if (Array.isArray(node)) return node.map((c) => this.textContent(c)).join('');
      if (typeof node === 'object') return this.textContent(node.children);
      return '';
    }
  };
}

test('Phase 3 Final Regression (A-F, J, K, M): Frontend reliability, 401 recovery, Unlock badge, Schedule unavailable & loading reset', async () => {
  const origFetch = global.fetch;
  const origSession = global.sessionStorage;
  const origLocal = global.localStorage;
  const origWindow = global.window;
  const origNavigator = global.navigator;

  const ss = createMemoryStorage();
  const ls = createMemoryStorage();
  const sid = 'final-regression-session';
  const storedMsgs = [
    { id: 'u-1', role: 'user', text: 'Saved turn', ts: '15:00' },
    { id: 'a-1', role: 'assistant', text: 'Saved reply', ts: '15:00', emotion: 'HAPPY' }
  ];
  ss.setItem('chitti.ai.sessionId', sid);
  ss.setItem(`chitti.ai.messages:${sid}`, JSON.stringify(storedMsgs));

  global.sessionStorage = ss;
  global.localStorage = ls;
  global.window = { isSecureContext: true, location: { hostname: 'localhost' } };
  global.navigator = { onLine: true };

  try {
    let spokenCount = 0;
    let refreshCalls = [];
    const pendingChat = [];

    global.fetch = (url, init = {}) => {
      if (url.includes('/api/ai/status')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          async text() { return JSON.stringify({ ok: true, configured: true, model: 'gemini-2.5-flash' }); }
        });
      }
      if (url.includes('/api/ai/context')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              ok: true,
              context: {
                localTime: '03:20 pm',
                weekday: 'Sunday',
                deviceOnline: false,
                sleeping: false,
                emotion: 'NEUTRAL',
                scheduleUnavailable: true,
                todayEventCount: 0,
                activeReminderCount: 0,
                water: { count: 2, goal: 8 },
                weather: { available: false }
              }
            });
          }
        });
      }
      if (url.includes('/api/ai/chat')) {
        return new Promise((resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const e = new Error('Aborted');
            e.name = 'AbortError';
            reject(e);
          }, { once: true });
          pendingChat.push({ resolve, reject, signal: init.signal });
        });
      }
      return Promise.resolve({ ok: true, status: 200, async text() { return '{}'; } });
    };

    const harness = createHookHarness();
    let chittiState = {
      authState: { checked: false, authRequired: true, authenticated: false },
      backendOnline: true,
      deviceOnline: false,
      confirmedStatus: null,
      lastSyncAt: null,
      capabilities: { geminiAiEnabled: true },
      notify() {},
      setPreviewState() {},
      refreshConnection: async (opts) => {
        refreshCalls.push(opts);
        return {};
      },
      proactivePrefs: { enabled: false, quietHours: {} },
      proactiveStatus: {},
      proactiveMessages: [],
      notificationPermission: 'default',
      saveProactivePrefs: async () => {},
      runProactiveCheckNow: async () => {},
      requestBrowserNotifications: async () => 'default'
    };

    const iconsProxy = new Proxy({}, { get: (_t, p) => () => `[icon:${String(p)}]` });
    const loadAiChat = (reactMock) => loadClientModule('pages/AIChat.jsx', {
      react: reactMock,
      'lucide-react': iconsProxy,
      '../context/ChittiContext': { useChitti: () => chittiState },
      '../utils/speech': {
        VOICE_LANGUAGES: [{ code: 'en-US', label: 'English (US)' }],
        getSpeechRecognitionCtor: () => null,
        getVoiceCapabilities: () => ({
          secureContext: true,
          online: true,
          isLocalhost: true,
          speechRecognitionSupported: false,
          mediaRecorderSupported: false,
          speechSynthesisSupported: true
        }),
        speakText: () => { spokenCount += 1; return true; },
        startMediaRecording: async () => { throw new Error('unused'); },
        stopSpeaking: () => {}
      }
    });

    const AiChatMod = await loadAiChat(harness.ReactMock);
    const getInput = () => harness.findAll((n) => n.type === 'input' && n.props?.type === 'text')[0];
    const getForm = () => harness.findAll((n) => n.type === 'form')[0];
    const getSendBtn = () => harness.findAll((n) => n.type === 'button' && n.props?.type === 'submit')[0];

    // A. Auth hydration hold preserves sessionStorage + locked header shows "Unlock Required"
    harness.mount(() => AiChatMod.default());
    assert.ok(ss.getItem(`chitti.ai.messages:${sid}`));
    assert.match(harness.textContent(harness.getTree()), /Unlock Required/);

    // Resolve auth -> restores history & fetches context (J. Schedule unavailable rendered in context strip)
    chittiState = { ...chittiState, authState: { checked: true, authRequired: true, authenticated: true } };
    harness.rerender();
    await new Promise((r) => setTimeout(r, 25));
    const afterAuthText = harness.textContent(harness.getTree());
    assert.match(afterAuthText, /Saved turn/);
    assert.match(afterAuthText, /Schedule unavailable/);
    assert.doesNotMatch(afterAuthText, /0 today • 0 reminders/);

    // C, B, D, M. Double-submit sends 1 req; 503 preserves draft & loading resets cleanly; Retry sends once cleanly
    getInput().props.onChange({ target: { value: 'Hello final check' } });
    getForm().props.onSubmit({ preventDefault() {} });
    getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(pendingChat.length, 1);
    assert.match(harness.textContent(getSendBtn()), /Sending/);

    pendingChat[0].resolve({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      async text() { return ''; }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getInput().props.value, 'Hello final check');
    assert.doesNotMatch(harness.textContent(getSendBtn()), /Sending/);
    assert.doesNotMatch(harness.textContent(harness.getTree()), /API Key Missing/);

    // K. HTTP 401 triggers refreshConnection({ full: false }), throttles repeats, preserves valid history until confirmed
    const retryBtn = harness.findAll((n) => n.type === 'button' && harness.textContent(n).includes('Retry'))[0];
    assert.ok(retryBtn);
    pendingChat.length = 0;
    retryBtn.props.onClick();
    assert.equal(pendingChat.length, 1);
    pendingChat[0].resolve({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      async text() { return JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }); }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(refreshCalls.length, 1);
    assert.deepEqual(refreshCalls[0], { full: false });
    assert.ok(ss.getItem(`chitti.ai.messages:${sid}`), '401 recovery must not wipe sessionStorage before auth check resolves');
    assert.match(harness.textContent(harness.getTree()), /Session expired/i);

    // Repeating another 401 immediately inside cooldown is throttled (avoids repeated refresh calls)
    const retry401 = harness.findAll((n) => n.type === 'button' && harness.textContent(n).includes('Retry'))[0];
    assert.ok(retry401);
    pendingChat.length = 0;
    retry401.props.onClick();
    pendingChat[0].resolve({
      ok: false,
      status: 401,
      async text() { return JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }); }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(refreshCalls.length, 1);

    // Simulate ChittiContext updating authState -> false after 401 refresh: banner/badge flips to Unlock Required and clears storage
    chittiState = { ...chittiState, authState: { checked: true, authRequired: true, authenticated: false } };
    harness.rerender();
    assert.match(harness.textContent(harness.getTree()), /Unlock Required/);
    assert.equal(ss.getItem(`chitti.ai.messages:${sid}`), null);

    // Unlock again -> verify E/F (Cancel & Unmount Abort + AI_NOT_CONFIGURED)
    chittiState = { ...chittiState, authState: { checked: true, authRequired: true, authenticated: true } };
    harness.rerender();
    getInput().props.onChange({ target: { value: 'Cancel check' } });
    pendingChat.length = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    const cancelBtn = harness.findAll((n) => n.type === 'button' && harness.textContent(n) === 'Cancel')[0];
    assert.ok(cancelBtn);
    cancelBtn.props.onClick();
    assert.equal(pendingChat[0].signal.aborted, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.doesNotMatch(harness.textContent(getSendBtn()), /Sending/);
    assert.doesNotMatch(harness.textContent(harness.getTree()), /timed out/i);

    // AI_NOT_CONFIGURED marks API Key Missing
    pendingChat.length = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    pendingChat[0].resolve({
      ok: false,
      status: 503,
      async text() { return JSON.stringify({ ok: false, error: { code: 'AI_NOT_CONFIGURED', message: 'Missing key' } }); }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.match(harness.textContent(harness.getTree()), /API Key Missing/);

    // F. Unmount aborts active request and stops TTS side effects
    pendingChat.length = 0;
    spokenCount = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    assert.equal(pendingChat[0].signal.aborted, false);
    harness.unmount();
    assert.equal(pendingChat[0].signal.aborted, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(spokenCount, 0);
  } finally {
    global.fetch = origFetch;
    if (origSession === undefined) delete global.sessionStorage;
    else global.sessionStorage = origSession;
    if (origLocal === undefined) delete global.localStorage;
    else global.localStorage = origLocal;
    if (origWindow === undefined) delete global.window;
    else global.window = origWindow;
    if (origNavigator === undefined) delete global.navigator;
    else global.navigator = origNavigator;
  }
});

test('Phase 3 Final Regression (L): Transcription error mapping covers mic permission, empty audio, unsupported format, network, timeout, rate limit & invalid JSON response', async () => {
  const aiMod = await loadClientModule('services/aiService.js');

  assert.equal(aiMod.classifyTranscribeError({ name: 'NotAllowedError' }).category, 'PERMISSION_DENIED');
  assert.equal(aiMod.classifyTranscribeError({ code: 'EMPTY_AUDIO' }).category, 'EMPTY_AUDIO');
  assert.equal(aiMod.classifyTranscribeError({ code: 'INVALID_AUDIO_FORMAT', status: 400 }).category, 'UNSUPPORTED_FORMAT');
  assert.equal(aiMod.classifyTranscribeError({ name: 'NotSupportedError' }).category, 'UNSUPPORTED_FORMAT');
  assert.equal(aiMod.classifyTranscribeError({ code: 'NETWORK_ERROR', status: 0 }).category, 'NETWORK_ERROR');
  assert.equal(aiMod.classifyTranscribeError({ code: 'AI_TIMEOUT', status: 504 }).category, 'TIMEOUT');
  assert.equal(aiMod.classifyTranscribeError({ code: 'TIMEOUT', status: 0 }).category, 'TIMEOUT');
  assert.equal(aiMod.classifyTranscribeError({ code: 'AI_RATE_LIMITED', status: 429 }).category, 'RATE_LIMITED');
  assert.equal(aiMod.classifyTranscribeError({ code: 'AI_MALFORMED_RESPONSE', status: 502 }).category, 'INVALID_RESPONSE');
  assert.equal(aiMod.classifyTranscribeError({ code: 'INVALID_TRANSCRIBE_RESPONSE', status: 502 }).category, 'INVALID_RESPONSE');
  assert.equal(aiMod.classifyTranscribeError({ status: 401 }).needsAuthRefresh, true);

  // Backend transcribeAudio rejects truncated JSON & schema-missing JSON cleanly as 502 AI_MALFORMED_RESPONSE
  const truncatedSvc = createGeminiService({
    config: { geminiApiKey: 'test-key', geminiModel: 'gemini-2.5-flash', geminiTimeoutMs: 2000, geminiMaxHistoryTurns: 12 },
    logger: silentLogger,
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: '{"transcript": "half cut' };
        }
      }
    })
  });
  await assert.rejects(
    truncatedSvc.transcribeAudio({ audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' }),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE'
  );

  const schemaMissingSvc = createGeminiService({
    config: { geminiApiKey: 'test-key', geminiModel: 'gemini-2.5-flash', geminiTimeoutMs: 2000, geminiMaxHistoryTurns: 12 },
    logger: silentLogger,
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: JSON.stringify({ wrongField: 'no transcript key' }) };
        }
      }
    })
  });
  await assert.rejects(
    schemaMissingSvc.transcribeAudio({ audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' }),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE'
  );

  // Silence JSON {"transcript": ""} stays valid
  const silenceSvc = createGeminiService({
    config: { geminiApiKey: 'test-key', geminiModel: 'gemini-2.5-flash', geminiTimeoutMs: 2000, geminiMaxHistoryTurns: 12 },
    logger: silentLogger,
    aiClientFactory: () => ({
      models: {
        async generateContent() {
          return { text: JSON.stringify({ transcript: '', detectedLanguage: 'en-US' }) };
        }
      }
    })
  });
  const silenceRes = await silenceSvc.transcribeAudio({ audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' });
  assert.equal(silenceRes.transcript, '');
});

test('Phase 3 Final Regression (G, H, I, N, O): Backend malformed JSON, dedup/isolation, offline AI chat independence & Device Sleep Awareness', async () => {
  // G & H & I verified together in compact end-to-end server lifecycle
  assert.throws(
    () => parseModelOutput('{"reply": "broken'),
    (err) => err.statusCode === 502 && err.code === 'AI_MALFORMED_RESPONSE'
  );

  let sdkCalls = 0;
  let capturedPrompts = [];
  let releaseDeferred = null;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-p3-final-'));
  const storageFile = path.join(tmpDir, 'store.json');
  const passcode = 'final-reg-passcode-1234';
  const deviceToken = 'final-reg-device-token-1234';

  const appCtx = createApp({
    port: 0,
    logLevel: 'error',
    storageFile,
    deviceToken,
    dashboardPasscode: passcode,
    dashboardSessionSecret: 'final-reg-secret-0123456789abcdef',
    storageBackend: 'json',
    geminiApiKey: 'test-key-final',
    geminiModel: 'gemini-2.5-flash',
    geminiTimeoutMs: 3000,
    aiClientFactory: () => ({
      models: {
        generateContent({ config }) {
          sdkCalls += 1;
          capturedPrompts.push(config.systemInstruction);
          if (sdkCalls <= 2) {
            return new Promise((resolve) => {
              const prev = releaseDeferred;
              releaseDeferred = () => {
                if (prev) prev();
                resolve({
                  text: JSON.stringify({
                    reply: `Response-${sdkCalls}`,
                    emotion: 'HAPPY',
                    shouldExpressEmotion: false,
                    actionType: 'NONE',
                    explicitAction: false
                  })
                });
              };
            });
          }
          const liveSection = config.systemInstruction.split('\n[LIVE CONTEXT]\n').pop() || '';
          const isSleeping = liveSection.includes('Physical OLED State: SLEEPING');
          const isOffline = liveSection.includes('OFFLINE');
          return Promise.resolve({
            text: JSON.stringify({
              reply: isOffline
                ? 'ESP32 is offline right now, but I am right here in chat!'
                : isSleeping
                  ? 'My OLED eyes are currently sleeping.'
                  : 'My OLED eyes are awake!',
              emotion: isSleeping ? 'SLEEPY' : 'HAPPY',
              shouldExpressEmotion: false,
              actionType: 'NONE',
              explicitAction: false
            })
          });
        }
      }
    })
  });

  await appCtx.storage.init();
  const srv = await new Promise((resolve) => {
    const s = appCtx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;

  try {
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode })
    }).then((r) => r.json());
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.token}` };

    // H & I. Concurrent identical requests share 1 call; different session runs independently
    const req1 = fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'Hi CHITTI!', sessionId: 'iso-a' })
    }).then((r) => r.json());
    const req2 = fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: '  hi  chitti! ', sessionId: 'iso-a' })
    }).then((r) => r.json());
    const req3 = fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'Hi CHITTI!', sessionId: 'iso-b' })
    }).then((r) => r.json());

    // Poll briefly until both independent sessions hit the mock SDK
    for (let i = 0; i < 40 && sdkCalls < 2; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(sdkCalls, 2);
    releaseDeferred();
    const [r1, r2, r3] = await Promise.all([req1, req2, req3]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, true);

    // N. ESP32 offline -> AI chat still succeeds with 200 and OFFLINE guard
    const offlineRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'Are you still there?', sessionId: 'offline-chat' })
    }).then((r) => r.json());
    assert.equal(offlineRes.ok, true);
    assert.equal(offlineRes.contextSummary.deviceOnline, false);
    assert.match(offlineRes.reply, /offline/i);

    // O. Device Sleep Awareness regression: Online + sleeping=true injects SLEEPING ACCURACY GUARD
    const syncRes = await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'SLEEPY',
        page: 'FACE',
        sleeping: true,
        nightNow: true,
        wifiConnected: true,
        acknowledgedIds: []
      })
    });
    assert.equal(syncRes.status, 200);
    const sleepChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'Are you awake?', sessionId: 'sleep-reg' })
    }).then((r) => r.json());
    assert.equal(sleepChat.ok, true);
    assert.equal(sleepChat.contextSummary.deviceOnline, true);
    assert.equal(sleepChat.contextSummary.sleeping, true);
    assert.match(sleepChat.reply, /sleeping/i);
    assert.match(capturedPrompts[capturedPrompts.length - 1], /SLEEPING ACCURACY GUARD/);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    appCtx.scheduleService.stopScheduler?.();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  // J. Verify buildCompanionContext scheduleUnavailable=true honors honest messaging
  const ctx = await buildCompanionContext({
    deviceId: 'CHITTI_001',
    deviceService: { async getDeviceStatus() { return { registered: false, online: false }; } },
    scheduleService: { async getScheduleSnapshot() { throw new Error('DB down'); } },
    config: { defaultTimezone: 'Asia/Kolkata' }
  });
  assert.equal(ctx.summary.scheduleUnavailable, true);
  assert.match(ctx.contextBlock, /Calendar & Reminders: temporarily unavailable/);
});
