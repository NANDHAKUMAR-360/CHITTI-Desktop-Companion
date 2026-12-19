const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');
const { createCommandService } = require('../src/services/commandService');

const TEST_DEVICE_TOKEN = 'stage12-device-token-1234567890';
const TEST_PASSCODE = 'stage12-passcode-1234';

function createInstrumentedSupabaseStub() {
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
    delete: new Map()
  };

  function inc(kind, tbl) {
    opCounts[kind].set(tbl, (opCounts[kind].get(tbl) || 0) + 1);
  }

  return {
    tables,
    resetCounts() {
      opCounts.select.clear();
      opCounts.insert.clear();
      opCounts.upsert.clear();
      opCounts.delete.clear();
    },
    getCounts(tbl) {
      return {
        select: opCounts.select.get(tbl) || 0,
        insert: opCounts.insert.get(tbl) || 0,
        upsert: opCounts.upsert.get(tbl) || 0,
        delete: opCounts.delete.get(tbl) || 0
      };
    },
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
            inc('select', tableName);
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
    }
  };
}

test('Stage 12.1: insertDeviceCommand uses single INSERT and getDeviceCommandById hits cache/PK cleanly', async () => {
  const stub = createInstrumentedSupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  let fakeNow = 50000;

  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 },
    nowFn: () => fakeNow
  });
  await storage.init();

  // Warm commands cache once so we simulate steady-state active Render backend
  assert.deepEqual(await storage.getDeviceCommands('CHITTI_001'), []);
  stub.resetCounts();

  const cmdSvc = createCommandService({ storage, config: { maxCommandHistory: 100 }, logger });
  const created = await cmdSvc.createCommand({
    deviceId: 'CHITTI_001',
    type: 'EMOTION',
    payload: { emotion: 'HAPPY', durationMs: 3000, priority: 2 }
  });

  // Direct INSERT without pre-insert SELECT *
  assert.deepEqual(stub.getCounts('chitti_commands'), { select: 0, insert: 1, upsert: 0, delete: 0 });

  // Non-refresh lookup reads warm cache with 0 DB reads
  stub.resetCounts();
  const cachedCmd = await cmdSvc.getCommandById('CHITTI_001', created.id, { refresh: false });
  assert.equal(cachedCmd.status, 'PENDING');
  assert.equal(stub.getCounts('chitti_commands').select, 0);

  // Forced refresh uses single-row PK lookup
  stub.resetCounts();
  const refreshedCmd = await cmdSvc.getCommandById('CHITTI_001', created.id, { refresh: true });
  assert.equal(refreshedCmd.id, created.id);
  assert.equal(stub.getCounts('chitti_commands').select, 1);

  // Deliver & ACK preserves lifecycle cleanly
  const delivered = await cmdSvc.getPendingCommands('CHITTI_001', { markDelivered: true, deviceFormat: true });
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].payload.emotion, 'HAPPY');

  const ack = await cmdSvc.acknowledgeCommands('CHITTI_001', [created.id]);
  assert.deepEqual(ack.acknowledged, [created.id]);
  assert.equal((await cmdSvc.getCommandById('CHITTI_001', created.id, { refresh: false })).status, 'ACKNOWLEDGED');
});

test('Stage 12.1: Light dashboard status and ESP32 sync avoid schedule table reads and emit Server-Timing', async () => {
  const stub = createInstrumentedSupabaseStub();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-key',
    logger,
    client: stub,
    cacheTtls: { deviceMs: 1000, commandMs: 1000, scheduleMs: 5000, settingsMs: 5000 }
  });
  await storage.init();

  const { app } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: TEST_DEVICE_TOKEN,
    dashboardPasscode: TEST_PASSCODE,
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
    const data = await res.json();
    return {
      status: res.status,
      serverTiming: res.headers.get('server-timing'),
      data
    };
  }

  try {
    const login = await req('POST', '/api/auth/login', { body: { passcode: TEST_PASSCODE } });
    assert.equal(login.status, 200);
    const dashHeaders = { Authorization: `Bearer ${login.data.token}` };
    const devHeaders = { 'x-device-token': TEST_DEVICE_TOKEN };

    stub.resetCounts();
    const sync1 = await req('POST', '/api/device/sync', {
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
    assert.equal(sync1.status, 200);
    assert.match(sync1.serverTiming || '', /total;dur=/);
    assert.match(sync1.serverTiming || '', /db_read;dur=/);
    assert.match(sync1.serverTiming || '', /db_write;dur=/);
    // Hot ESP32 sync must NOT query calendar, reminder, or reminder log tables
    assert.equal(stub.getCounts('chitti_calendar_events').select, 0);
    assert.equal(stub.getCounts('chitti_reminders').select, 0);
    assert.equal(stub.getCounts('chitti_reminder_logs').select, 0);

    // Light dashboard status skips all 3 schedule tables while keeping compatibility without ?light=1
    stub.resetCounts();
    const lightDash = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001&light=1', {
      headers: dashHeaders
    });
    assert.equal(lightDash.status, 200);
    assert.equal(lightDash.data.device.online, true);
    assert.equal(lightDash.data.scheduleReserved, undefined);
    assert.equal(stub.getCounts('chitti_calendar_events').select, 0);
    assert.equal(stub.getCounts('chitti_reminders').select, 0);
    assert.equal(stub.getCounts('chitti_reminder_logs').select, 0);

    stub.resetCounts();
    const fullDash = await req('GET', '/api/dashboard/status?deviceId=CHITTI_001', {
      headers: dashHeaders
    });
    assert.equal(fullDash.status, 200);
    assert.ok(fullDash.data.scheduleReserved);
    assert.equal(stub.getCounts('chitti_calendar_events').select, 1);

    // Command create -> ESP32 deliver -> ESP32 ACK -> single-row command lookup
    const cmdRes = await req('POST', '/api/commands/emotion', {
      headers: dashHeaders,
      body: { emotion: 'EXCITED', durationMs: 3000, priority: 2 }
    });
    assert.equal(cmdRes.status, 201);
    assert.match(cmdRes.serverTiming || '', /db_write;dur=/);

    const cmdId = cmdRes.data.command.id;
    const pollDeliver = await req('POST', '/api/device/sync', {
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
    assert.equal(pollDeliver.data.commands.length, 1);
    assert.equal(pollDeliver.data.commands[0].id, cmdId);

    const ackSync = await req('POST', '/api/device/sync', {
      headers: devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'EXCITED',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        firmwareVersion: '4.4.0',
        acknowledgedIds: [cmdId]
      }
    });
    assert.deepEqual(ackSync.data.ackResult.acknowledged, [cmdId]);

    // Warm command lookup succeeds with 0 extra DB reads and Server-Timing present
    stub.resetCounts();
    const cmdLookup = await req('GET', `/api/dashboard/commands/${cmdId}?deviceId=CHITTI_001`, {
      headers: dashHeaders
    });
    assert.equal(cmdLookup.status, 200);
    assert.equal(cmdLookup.data.command.status, 'ACKNOWLEDGED');
    assert.equal(stub.getCounts('chitti_commands').select, 0);
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
