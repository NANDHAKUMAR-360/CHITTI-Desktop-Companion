const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require(require.resolve('esbuild', { paths: [path.resolve(__dirname, '../../client')] }));

/**
 * Bundles a frontend module in memory with Vite env defines stubbed so real
 * production JS/JSX code runs natively inside Node tests without temp artifacts.
 */
async function loadClientModule(entryRelPath, customModules = {}) {
  const entryAbs = path.resolve(__dirname, '../../client/src', entryRelPath);
  const plugin = {
    name: 'test-mocks',
    setup(build) {
      for (const modName of Object.keys(customModules)) {
        build.onResolve({ filter: new RegExp(`^${modName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }, () => ({
          path: modName,
          namespace: 'test-mock'
        }));
      }
      build.onLoad({ filter: /.*/, namespace: 'test-mock' }, (args) => ({
        contents: `module.exports = globalThis.__TEST_MODS__[${JSON.stringify(args.path)}];`,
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
    jsxFactory: 'globalThis.__h',
    jsxFragment: 'globalThis.__Frag',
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
  const prevMods = globalThis.__TEST_MODS__;
  const prevH = globalThis.__h;
  const prevFrag = globalThis.__Frag;
  globalThis.__TEST_MODS__ = customModules;
  globalThis.__h = (type, props, ...children) => ({ type, props: props || {}, children });
  globalThis.__Frag = Symbol('Fragment');

  try {
    const fn = new Function('require', 'module', 'exports', code);
    fn(require, mod, mod.exports);
    return mod.exports;
  } finally {
    globalThis.__TEST_MODS__ = prevMods;
    globalThis.__h = prevH;
    globalThis.__Frag = prevFrag;
  }
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
    _map: store
  };
}

/**
 * Minimal deterministic React hook runtime for executing real AIChat.jsx
 * state, refs, effects, cleanup, and user interactions cleanly in Node.
 */
function createHookHarness() {
  let cursor = 0;
  const states = [];
  const effects = [];
  const cleanups = [];
  let mounted = true;
  let rootTree = null;
  let currentRenderFn = null;

  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

  const ReactMock = {
    useState(init) {
      const idx = cursor++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? init() : init;
      }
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
      if (!(idx in states)) {
        states[idx] = { current: init };
      }
      return states[idx];
    },
    useMemo(factory, deps) {
      const idx = cursor++;
      if (!(idx in states) || depsChanged(states[idx].deps, deps)) {
        states[idx] = { val: factory(), deps };
      }
      return states[idx].val;
    },
    useCallback(fn, deps) {
      const idx = cursor++;
      if (!(idx in states) || depsChanged(states[idx].deps, deps)) {
        states[idx] = { fn, deps };
      }
      return states[idx].fn;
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
        if (typeof cleanups[item.idx] === 'function') {
          cleanups[item.idx]();
        }
        const cleanup = item.effect();
        states[item.idx] = { deps: item.deps };
        cleanups[item.idx] = typeof cleanup === 'function' ? cleanup : null;
      }
    }
  }

  function rerender() {
    if (!mounted || !currentRenderFn) return;
    const prevH = globalThis.__h;
    const prevFrag = globalThis.__Frag;
    globalThis.__h = (type, props, ...children) => ({ type, props: props || {}, children });
    globalThis.__Frag = Symbol('Fragment');
    try {
      cursor = 0;
      rootTree = currentRenderFn();
      flushEffects();
    } finally {
      globalThis.__h = prevH;
      globalThis.__Frag = prevFrag;
    }
  }

  function findNodes(node, predicate, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const n of node) findNodes(n, predicate, out);
      return out;
    }
    if (predicate(node)) out.push(node);
    if (node.children) findNodes(node.children, predicate, out);
    return out;
  }

  return {
    ReactMock,
    mount(renderFn) {
      mounted = true;
      currentRenderFn = renderFn;
      rerender();
    },
    rerender,
    unmount() {
      mounted = false;
      for (const fn of cleanups) {
        if (typeof fn === 'function') fn();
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

test('Phase 3 Priority 1 (api.js & aiService.js): AbortSignal reaches fetch and distinguishes CLIENT_ABORTED vs TIMEOUT vs 503 vs AI_NOT_CONFIGURED', async () => {
  const origFetch = global.fetch;
  const origSession = global.sessionStorage;
  global.sessionStorage = createMemoryStorage();

  try {
    const apiMod = await loadClientModule('services/api.js');
    const aiMod = await loadClientModule('services/aiService.js');

    // 1. AbortSignal reaches fetch and maps external cancel cleanly to CLIENT_ABORTED (not TIMEOUT)
    let observedFetchSignal = null;
    global.fetch = (_url, init) => {
      observedFetchSignal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        }, { once: true });
      });
    };

    const userCtrl = new AbortController();
    const pendingReq = aiMod.sendAiChat({
      message: 'Hello',
      sessionId: 'abort-test',
      signal: userCtrl.signal
    });
    assert.ok(observedFetchSignal);
    assert.equal(observedFetchSignal.aborted, false);
    userCtrl.abort();
    assert.equal(observedFetchSignal.aborted, true);

    await assert.rejects(
      () => pendingReq,
      (err) => err.code === 'CLIENT_ABORTED' && err.status === 0
    );

    // Pre-aborted signal rejects as CLIENT_ABORTED without invoking fetch
    let fetchCalledOnPreAborted = false;
    global.fetch = () => { fetchCalledOnPreAborted = true; return Promise.resolve({}); };
    await assert.rejects(
      () => apiMod.apiRequest('/api/ai/chat', { signal: userCtrl.signal }),
      (err) => err.code === 'CLIENT_ABORTED'
    );
    assert.equal(fetchCalledOnPreAborted, false);

    // 2. Internal timeout expiry produces TIMEOUT (distinct from CLIENT_ABORTED)
    global.fetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const e = new Error('Timed out');
        e.name = 'AbortError';
        reject(e);
      }, { once: true });
    });
    await assert.rejects(
      () => apiMod.apiRequest('/api/ai/chat', { timeoutMs: 25 }),
      (err) => err.code === 'TIMEOUT'
    );

    // 3. Error classification & auth hydration action helpers
    assert.equal(aiMod.resolveAuthStorageSync({ checked: false, isAuthed: false }), 'WAIT');
    assert.equal(aiMod.resolveAuthStorageSync({ checked: true, isAuthed: false }), 'CLEAR');
    assert.equal(aiMod.resolveAuthStorageSync({ checked: true, isAuthed: true }), 'PERSIST');

    const c503 = aiMod.classifyAiChatError({ status: 503, code: 'HTTP_503', message: 'Backend waking up' });
    assert.equal(c503.markUnconfigured, false);
    assert.doesNotMatch(c503.message, /GEMINI_API_KEY/);

    const cMissing = aiMod.classifyAiChatError({ status: 503, code: 'AI_NOT_CONFIGURED', message: 'Missing key' });
    assert.equal(cMissing.markUnconfigured, true);
    assert.match(cMissing.message, /GEMINI_API_KEY/);
  } finally {
    global.fetch = origFetch;
    if (origSession === undefined) delete global.sessionStorage;
    else global.sessionStorage = origSession;
  }
});

test('Phase 3 Priority 1 (AIChat.jsx): Auth hydration, 503 handling, double-submit mutex, draft retry, cancel & unmount abort', async () => {
  const origFetch = global.fetch;
  const origSession = global.sessionStorage;
  const origLocal = global.localStorage;
  const origWindow = global.window;
  const origNavigator = global.navigator;

  const ss = createMemoryStorage();
  const ls = createMemoryStorage();
  global.sessionStorage = ss;
  global.localStorage = ls;
  global.window = { isSecureContext: true };
  global.navigator = { onLine: true };

  // Pre-seed sessionStorage chat history (simulating browser page reload F5)
  const sid = 'chitti-reload-test';
  ss.setItem('chitti.ai.sessionId', sid);
  ss.setItem(`chitti.ai.messages:${sid}`, JSON.stringify([
    { id: 'u-prev', role: 'user', text: 'Previous question', ts: '10:00' },
    { id: 'a-prev', role: 'assistant', text: 'Previous reply', emotion: 'HAPPY', ts: '10:00' }
  ]));

  const harness = createHookHarness();
  let spokenCount = 0;
  let chittiState = {
    authState: { checked: false, authRequired: true, authenticated: false },
    backendOnline: true,
    deviceOnline: false,
    confirmedStatus: null,
    lastSyncAt: null,
    capabilities: { geminiAiEnabled: true },
    notify() {},
    setPreviewState() {},
    refreshConnection: async () => ({}),
    proactivePrefs: { enabled: false, quietHours: {} },
    proactiveStatus: {},
    proactiveMessages: [],
    notificationPermission: 'default',
    saveProactivePrefs: async () => {},
    runProactiveCheckNow: async () => {},
    requestBrowserNotifications: async () => 'default'
  };

  const iconsProxy = new Proxy({}, { get: (_t, prop) => () => `[icon:${String(prop)}]` });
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
  const AIChat = AiChatMod.default;

  let fetchCalls = [];
  let pendingChatResolvers = [];

  global.fetch = (url, init = {}) => {
    fetchCalls.push({ url, method: init.method || 'GET', signal: init.signal });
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
        async text() { return JSON.stringify({ ok: true, context: null }); }
      });
    }
    return new Promise((resolve, reject) => {
      pendingChatResolvers.push({ resolve, reject, signal: init.signal, body: JSON.parse(init.body) });
      init.signal?.addEventListener('abort', () => {
        const e = new Error('Aborted');
        e.name = 'AbortError';
        reject(e);
      }, { once: true });
    });
  };

  try {
    // 1. Mount while authState.checked=false -> MUST preserve existing sessionStorage history!
    harness.mount(() => AIChat());
    assert.ok(ss.getItem(`chitti.ai.messages:${sid}`), 'sessionStorage must NOT be cleared while checked=false');

    // Hydrate after auth check succeeds -> previous messages are restored into UI
    chittiState = { ...chittiState, authState: { checked: true, authRequired: true, authenticated: true } };
    harness.rerender();
    await new Promise((r) => setTimeout(r, 15));
    const treeText1 = harness.textContent(harness.getTree());
    assert.match(treeText1, /Previous question/);
    assert.match(treeText1, /Previous reply/);

    // Helper getters for form + input + buttons
    const getForm = () => harness.findAll((n) => n.type === 'form')[0];
    const getInput = () => harness.findAll((n) => n.type === 'input' && n.props.type === 'text')[0];

    // 2. Synchronous double-submit sends ONLY 1 request
    getInput().props.onChange({ target: { value: 'Double tap prompt' } });
    fetchCalls.length = 0;
    pendingChatResolvers.length = 0;
    const form = getForm();
    form.props.onSubmit({ preventDefault() {} });
    form.props.onSubmit({ preventDefault() {} });
    assert.equal(pendingChatResolvers.length, 1);

    // Generic 503 fails request -> preserves draft in input, rolls back user bubble, does NOT show API key missing!
    pendingChatResolvers[0].resolve({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      async text() { return ''; }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getInput().props.value, 'Double tap prompt');
    const after503Text = harness.textContent(harness.getTree());
    assert.match(after503Text, /temporarily unavailable|waking up/i);
    assert.match(after503Text, /Ready/);
    assert.doesNotMatch(after503Text, /API Key Missing|GEMINI_API_KEY is not configured/i);
    assert.doesNotMatch(after503Text, /Previous reply.*Double tap prompt.*Double tap prompt/s);

    // Clicking Retry resubmits and appends ONLY 1 user message cleanly on success
    const retryBtn = harness.findAll((n) => n.type === 'button' && harness.textContent(n).includes('Retry'))[0];
    assert.ok(retryBtn);
    pendingChatResolvers.length = 0;
    retryBtn.props.onClick();
    assert.equal(pendingChatResolvers.length, 1);
    pendingChatResolvers[0].resolve({
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          ok: true,
          reply: 'Recovered reply!',
          emotion: 'HAPPY',
          shouldExpressEmotion: false
        });
      }
    });
    await new Promise((r) => setTimeout(r, 20));
    const afterRetryTree = harness.textContent(harness.getTree());
    assert.equal(afterRetryTree.match(/Double tap prompt/g).length, 1);
    assert.match(afterRetryTree, /Recovered reply!/);

    // 3. AI_NOT_CONFIGURED marks status unavailable (API Key Missing)
    getInput().props.onChange({ target: { value: 'Check missing key' } });
    pendingChatResolvers.length = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    pendingChatResolvers[0].resolve({
      ok: false,
      status: 503,
      async text() {
        return JSON.stringify({ ok: false, error: { code: 'AI_NOT_CONFIGURED', message: 'Missing key' } });
      }
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.match(harness.textContent(harness.getTree()), /API Key Missing/);
    assert.match(harness.textContent(harness.getTree()), /GEMINI_API_KEY/);

    // 4. User Cancel button aborts active request, restores draft, and does NOT show timeout error
    getInput().props.onChange({ target: { value: 'Cancel me cleanly' } });
    pendingChatResolvers.length = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    const reqToCancel = pendingChatResolvers[0];
    assert.equal(reqToCancel.signal.aborted, false);
    const cancelBtn = harness.findAll((n) => n.type === 'button' && harness.textContent(n) === 'Cancel')[0];
    assert.ok(cancelBtn);
    cancelBtn.props.onClick();
    assert.equal(reqToCancel.signal.aborted, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getInput().props.value, 'Cancel me cleanly');
    assert.doesNotMatch(harness.textContent(harness.getTree()), /timed out/i);

    // 5. Unmount aborts active request & stops TTS side effect
    pendingChatResolvers.length = 0;
    spokenCount = 0;
    getForm().props.onSubmit({ preventDefault() {} });
    const inFlightOnUnmount = pendingChatResolvers[0];
    assert.equal(inFlightOnUnmount.signal.aborted, false);
    harness.unmount();
    assert.equal(inFlightOnUnmount.signal.aborted, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(spokenCount, 0);

    // 6. Confirmed unauthenticated mount clears sessionStorage cleanly
    const harnessUnauth = createHookHarness();
    const AiChatUnauthMod = await loadAiChat(harnessUnauth.ReactMock);
    chittiState = { ...chittiState, authState: { checked: true, authRequired: true, authenticated: false } };
    harnessUnauth.mount(() => AiChatUnauthMod.default());
    assert.equal(ss.getItem(`chitti.ai.messages:${sid}`), null);
    harnessUnauth.unmount();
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
