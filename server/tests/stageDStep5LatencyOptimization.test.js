const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config/config');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { createCommandService } = require('../src/services/commandService');

const TEST_DEVICE_TOKEN = 'stage-d-step5-device-token-12345';
const TEST_PASSCODE = 'stage-d-step5-passcode-1234';

/**
 * Instrumented Supabase stub supporting Postgrest `.update().eq().in().neq()`
 * alongside `.select()`, `.insert()`, `.upsert()`, and `.delete()` so Step 5
 * targeted SQL operations can be counted and verified accurately.
 */
function createStep5SupabaseStub({ supportsUpdate = true } = {}) {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map()
  };

  const opCounts = {
    select: new Map(),
    insert: new Map(),
    upsert: new Map(),
    update: new Map(),
    delete: new Map()
  };
  const selectQueries = [];
  const updatePayloads = [];

  function inc(kind, tbl) {
    opCounts[kind].set(tbl, (opCounts[kind].get(tbl) || 0) + 1);
  }

  return {
    tables,
    selectQueries,
    updatePayloads,
    resetCounts() {
      opCounts.select.clear();
      opCounts.insert.clear();
      opCounts.upsert.clear();
      opCounts.update.clear();
      opCounts.delete.clear();
      selectQueries.length = 0;
      updatePayloads.length = 0;
    },
    getCounts(tbl) {
      return {
        select: opCounts.select.get(tbl) || 0,
        insert: opCounts.insert.get(tbl) || 0,
        upsert: opCounts.upsert.get(tbl) || 0,
        update: opCounts.update.get(tbl) || 0,
        delete: opCounts.delete.get(tbl) || 0
      };
    },
    from(tableName) {
      const store = tables[tableName];
      if (!store) throw new Error(`Unknown table ${tableName}`);

      const builder = {
        select() {
          const filters = [];
          let orderCol = null;
          let asc = true;
          let lim = null;
          const execute = () => {
            inc('select', tableName);
            selectQueries.push({ table: tableName, filters: [...filters], orderCol, lim });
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
              return { data: res.data[0] || null, error: null };
            },
            then(resolve) {
              resolve(execute());
            }
          };
          return chain;
        },
        async insert(records) {
          inc('insert', tableName);
          const list = Array.isArray(records) ? records : [records];
          for (const r of list) store.set(r.id, structuredClone(r));
          return { error: null };
        },
        async upsert(records) {
          inc('upsert', tableName);
          const list = Array.isArray(records) ? records : [records];
          const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings')
            ? 'device_id'
            : 'id';
          for (const r of list) store.set(r[pk], structuredClone(r));
          return { error: null };
        },
        delete() {
          return {
            async in(col, ids) {
              inc('delete', tableName);
              for (const [key, row] of [...store.entries()]) {
                if (ids.includes(row[col])) store.delete(key);
              }
              return { error: null };
            }
          };
        }
      };

      if (supportsUpdate) {
        builder.update = (patch) => {
          const eqFilters = [];
          const inFilters = [];
          const neqFilters = [];
          const execute = () => {
            inc('update', tableName);
            updatePayloads.push({ table: tableName, patch: structuredClone(patch), eqFilters: [...eqFilters], inFilters: [...inFilters], neqFilters: [...neqFilters] });
            for (const [key, row] of [...store.entries()]) {
              const matchEq = eqFilters.every(([c, v]) => row[c] === v);
              const matchIn = inFilters.every(([c, vals]) => vals.includes(row[c]));
              const matchNeq = neqFilters.every(([c, v]) => row[c] !== v);
              if (matchEq && matchIn && matchNeq) {
                store.set(key, { ...row, ...structuredClone(patch) });
              }
            }
            return { error: null };
          };
          const chain = {
            eq(col, val) { eqFilters.push([col, val]); return chain; },
            in(col, vals) { inFilters.push([col, [...vals]]); return chain; },
            neq(col, val) { neqFilters.push([col, val]); return chain; },
            then(resolve) {
              resolve(execute());
            }
          };
          return chain;
        };
      }

      return builder;
    }
  };
}

test('Stage D Step 5: Config defaults device/command cache TTLs to 2500ms while preserving overrides', () => {
  const prevDev = process.env.SUPABASE_CACHE_TTL_DEVICE_MS;
  const prevCmd = process.env.SUPABASE_CACHE_TTL_COMMAND_MS;
  try {
    delete process.env.SUPABASE_CACHE_TTL_DEVICE_MS;
    delete process.env.SUPABASE_CACHE_TTL_COMMAND_MS;

    const defaults = loadConfig({ deviceToken: TEST_DEVICE_TOKEN, storageBackend: 'json' });
    assert.equal(defaults.supabaseCacheTtlDeviceMs, 2500);
    assert.equal(defaults.supabaseCacheTtlCommandMs, 2500);

    const custom = loadConfig({
      deviceToken: TEST_DEVICE_TOKEN,
      storageBackend: 'json',
      supabaseCacheTtlDeviceMs: 1800,
      supabaseCacheTtlCommandMs: 2100
    });
    assert.equal(custom.supabaseCacheTtlDeviceMs, 1800);
    assert.equal(custom.supabaseCacheTtlCommandMs, 2100);
  } finally {
    if (prevDev === undefined) delete process.env.SUPABASE_CACHE_TTL_DEVICE_MS;
    else process.env.SUPABASE_CACHE_TTL_DEVICE_MS = prevDev;
    if (prevCmd === undefined) delete process.env.SUPABASE_CACHE_TTL_COMMAND_MS;
    else process.env.SUPABASE_CACHE_TTL_COMMAND_MS = prevCmd;
  }
});

test('Stage D Step 5: Heartbeat registration and expired-TTL flushes eliminate redundant pre-SELECT', async () => {
  const stub = createStep5SupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let fakeNow = 100000;

  const storageA = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => fakeNow
  });
  await storageA.init();

  const storageB = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => fakeNow
  });
  await storageB.init();

  // 1. Initial device registration: 1 remote check + 1 upsert (was 2 selects + 1 upsert)
  stub.resetCounts();
  const reg = await storageA.upsertDevice('CHITTI_001', () => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: new Date(fakeNow).toISOString(),
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: 1,
    status: { emotion: 'NEUTRAL', page: 'FACE', sleeping: false, wifiConnected: true }
  }));
  assert.equal(reg.heartbeatCount, 1);
  assert.deepEqual(stub.getCounts('chitti_devices'), { select: 1, insert: 0, upsert: 1, update: 0, delete: 0 });

  // 2. Non-significant heartbeat inside 2000ms buffer: 0 DB operations
  fakeNow += 1200;
  stub.resetCounts();
  const buffered = await storageA.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1
  }));
  assert.equal(buffered.heartbeatCount, 2);
  assert.deepEqual(stub.getCounts('chitti_devices'), { select: 0, insert: 0, upsert: 0, update: 0, delete: 0 });

  // 3. Steady-state heartbeat after TTL (2500ms) and flush window (>=2000ms): 1 SELECT + 1 UPSERT (not 2+1)
  fakeNow += 2600;
  stub.resetCounts();
  const steady = await storageA.upsertDevice('CHITTI_001', (prev) => ({
    ...prev,
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: prev.heartbeatCount + 1
  }));
  assert.equal(steady.heartbeatCount, 3);
  assert.deepEqual(stub.getCounts('chitti_devices'), { select: 1, insert: 0, upsert: 1, update: 0, delete: 0 });

  // 4. Dual-instance reconciliation still preserves heartbeatCount increments across instances
  fakeNow += 500;
  stub.resetCounts();
  const fromB = await storageB.upsertDevice('CHITTI_001', (prev) => ({
    deviceId: 'CHITTI_001',
    firstSeenAt: prev?.firstSeenAt || new Date(fakeNow).toISOString(),
    lastSeenAt: new Date(fakeNow).toISOString(),
    lastSeenMs: fakeNow,
    heartbeatCount: (prev?.heartbeatCount || 0) + 1,
    status: { emotion: 'HAPPY', page: 'FACE', sleeping: false, wifiConnected: true }
  }));
  assert.equal(fromB.heartbeatCount, 4);
  assert.equal(fromB.status.emotion, 'HAPPY');
  assert.deepEqual(stub.getCounts('chitti_devices'), { select: 1, insert: 0, upsert: 1, update: 0, delete: 0 });
});

test('Stage D Step 5: Targeted command ACK lifecycle, device isolation, duplicate idempotency & upsert fallback', async () => {
  const stub = createStep5SupabaseStub({ supportsUpdate: true });
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let fakeNow = 200000;

  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => fakeNow
  });
  await storage.init();
  const cmdSvc = createCommandService({ storage, config: { maxCommandHistory: 100 }, logger });

  // Seed unrelated historical commands to prove single ACK does not scan/re-upsert all rows
  const cmd1 = await cmdSvc.createCommand({ deviceId: 'CHITTI_001', type: 'EMOTION', payload: { emotion: 'HAPPY', durationMs: 3000, priority: 2 } });
  const cmd2 = await cmdSvc.createCommand({ deviceId: 'CHITTI_001', type: 'EMOTION', payload: { emotion: 'EXCITED', durationMs: 3000, priority: 2 } });
  const cmdOther = await cmdSvc.createCommand({ deviceId: 'CHITTI_002', type: 'WAKE', payload: {} });

  // Deliver PENDING -> DELIVERED for CHITTI_001
  const delivered = await cmdSvc.getPendingCommands('CHITTI_001', { markDelivered: true, deviceFormat: true });
  assert.equal(delivered.length, 2);
  assert.equal((await cmdSvc.getCommandById('CHITTI_001', cmd1.id)).status, 'DELIVERED');

  // Single-command ACK uses 1 targeted PK SELECT + 1 targeted .update() (0 upserts)
  fakeNow += 400;
  stub.resetCounts();
  const ack1 = await cmdSvc.acknowledgeCommands('CHITTI_001', [cmd1.id]);
  assert.deepEqual(ack1, { acknowledged: [cmd1.id], alreadyAcknowledged: [], notFound: [] });
  assert.deepEqual(stub.getCounts('chitti_commands'), { select: 1, insert: 0, upsert: 0, update: 1, delete: 0 });
  assert.equal(stub.selectQueries[0].filters.length, 2); // device_id + id PK lookup
  assert.deepEqual(stub.selectQueries[0].filters, [['device_id', 'CHITTI_001'], ['id', cmd1.id]]);
  assert.equal(stub.updatePayloads[0].patch.status, 'ACKNOWLEDGED');
  const ackedCmd1 = await cmdSvc.getCommandById('CHITTI_001', cmd1.id, { refresh: false });
  assert.equal(ackedCmd1.status, 'ACKNOWLEDGED');
  const originalAckedAt = ackedCmd1.acknowledgedAt;

  // Duplicate ACK is idempotent: 0 writes & preserves original acknowledgedAt
  fakeNow += 500;
  stub.resetCounts();
  const dupAck = await cmdSvc.acknowledgeCommands('CHITTI_001', [cmd1.id]);
  assert.deepEqual(dupAck, { acknowledged: [], alreadyAcknowledged: [cmd1.id], notFound: [] });
  assert.deepEqual(stub.getCounts('chitti_commands'), { select: 1, insert: 0, upsert: 0, update: 0, delete: 0 });
  assert.equal((await cmdSvc.getCommandById('CHITTI_001', cmd1.id)).acknowledgedAt, originalAckedAt);

  // Device isolation: CHITTI_001 cannot ACK CHITTI_002's command
  stub.resetCounts();
  const crossAck = await cmdSvc.acknowledgeCommands('CHITTI_001', [cmdOther.id]);
  assert.deepEqual(crossAck, { acknowledged: [], alreadyAcknowledged: [], notFound: [cmdOther.id] });
  assert.deepEqual(stub.getCounts('chitti_commands'), { select: 1, insert: 0, upsert: 0, update: 0, delete: 0 });
  assert.equal((await cmdSvc.getCommandById('CHITTI_002', cmdOther.id)).status, 'PENDING');

  // Batch ACK mixes already-acked cmd1 + deliverable cmd2 + missing id
  stub.resetCounts();
  const batchAck = await cmdSvc.acknowledgeCommands('CHITTI_001', [cmd1.id, cmd2.id, 'missing-id']);
  assert.deepEqual(batchAck, {
    acknowledged: [cmd2.id],
    alreadyAcknowledged: [cmd1.id],
    notFound: ['missing-id']
  });
  assert.equal(stub.getCounts('chitti_commands').update, 1);
  assert.equal((await cmdSvc.getCommandById('CHITTI_001', cmd2.id)).status, 'ACKNOWLEDGED');

  // Fallback path when client stub does not expose .update()
  const fallbackStub = createStep5SupabaseStub({ supportsUpdate: false });
  const fallbackStorage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: fallbackStub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 }
  });
  await fallbackStorage.init();
  const fallbackCmdSvc = createCommandService({ storage: fallbackStorage, config: { maxCommandHistory: 100 }, logger });
  const fbCmd = await fallbackCmdSvc.createCommand({ deviceId: 'CHITTI_001', type: 'WAKE', payload: {} });
  const fbAck = await fallbackCmdSvc.acknowledgeCommands('CHITTI_001', [fbCmd.id]);
  assert.deepEqual(fbAck.acknowledged, [fbCmd.id]);
  assert.equal(fallbackStub.getCounts('chitti_commands').upsert, 1);
});

test('Stage D Step 5: Dashboard polls respect 2500ms cache TTL, ?refresh=1, invalidateCache, and online/offline state', async () => {
  const stub = createStep5SupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 2500, commandMs: 2500, scheduleMs: 5000, settingsMs: 5000 }
  });
  await storage.init();

  const { app } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
    deviceOfflineThresholdMs: 60,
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

    // Initial sync registers device
    const syncRes = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.4.0',
        acknowledgedIds: []
      }
    });
    assert.equal(syncRes.status, 200);

    // Light dashboard poll within 2500ms TTL hits warm write-through cache (0 DB reads)
    stub.resetCounts();
    const poll1 = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', { headers: dashHeaders });
    assert.equal(poll1.status, 200);
    assert.equal(poll1.data.device.online, true);
    assert.equal(stub.getCounts('chitti_devices').select, 0);
    assert.equal(stub.getCounts('chitti_commands').select, 0);

    // Explicit ?refresh=1 forces remote reads when user requests Sync
    stub.resetCounts();
    const forced = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1&refresh=1', { headers: dashHeaders });
    assert.equal(forced.status, 200);
    assert.equal(stub.getCounts('chitti_devices').select, 1);
    assert.equal(stub.getCounts('chitti_commands').select, 1);

    // Explicit cache invalidation forces next standard poll to re-read from DB
    storage.invalidateCache('devices', 'CHITTI_001');
    storage.invalidateCache('commands', 'CHITTI_001');
    stub.resetCounts();
    const afterInv = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', { headers: dashHeaders });
    assert.equal(afterInv.status, 200);
    assert.equal(stub.getCounts('chitti_devices').select, 1);
    assert.equal(stub.getCounts('chitti_commands').select, 1);

    // Wait past offlineThresholdMs (60ms): online transitions to false cleanly without waiting for cache expiry
    await new Promise((resolve) => setTimeout(resolve, 90));
    const offlinePoll = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', { headers: dashHeaders });
    assert.equal(offlinePoll.status, 200);
    assert.equal(offlinePoll.data.device.online, false);

    // New heartbeat restores online: true immediately
    await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.4.0',
        acknowledgedIds: []
      }
    });
    const backOnline = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', { headers: dashHeaders });
    assert.equal(backOnline.status, 200);
    assert.equal(backOnline.data.device.online, true);
    assert.equal(backOnline.data.device.status.emotion, 'HAPPY');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
