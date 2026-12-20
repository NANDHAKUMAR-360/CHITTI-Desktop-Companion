const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { createApp } = require('../src/app');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

function createSupabaseStub() {
  const tables = {
    chitti_devices: new Map(),
    chitti_commands: new Map(),
    chitti_calendar_events: new Map(),
    chitti_reminders: new Map(),
    chitti_reminder_logs: new Map(),
    chitti_dashboard_settings: new Map(),
    chitti_hydration_state: new Map()
  };

  function from(tableName) {
    const store = tables[tableName];
    if (!store) throw new Error(`Unknown table: ${tableName}`);
    return {
      select() {
        const filters = [];
        let orderCol = null;
        let asc = true;
        let lim = null;
        const exec = () => {
          let rows = [...store.values()];
          for (const [c, v] of filters) rows = rows.filter((r) => r[c] === v);
          if (orderCol) {
            rows.sort((a, b) => (a[orderCol] === b[orderCol] ? 0 : (asc ? (a[orderCol] < b[orderCol] ? -1 : 1) : (a[orderCol] > b[orderCol] ? -1 : 1))));
          }
          if (lim !== null) rows = rows.slice(0, lim);
          return { data: rows.map((r) => structuredClone(r)), error: null };
        };
        const chain = {
          eq(c, v) { filters.push([c, v]); return chain; },
          order(c, opts = {}) { orderCol = c; asc = opts.ascending !== false; return chain; },
          limit(n) { lim = n; return chain; },
          async maybeSingle() {
            const res = exec();
            return { data: res.data[0] || null, error: null };
          },
          then(resolve) { resolve(exec()); }
        };
        return chain;
      },
      async upsert(records) {
        const list = Array.isArray(records) ? records : [records];
        const pk = (tableName === 'chitti_devices' || tableName === 'chitti_dashboard_settings' || tableName === 'chitti_hydration_state')
          ? 'device_id'
          : 'id';
        for (const r of list) store.set(r[pk], structuredClone(r));
        return { error: null };
      },
      async insert(records) {
        const list = Array.isArray(records) ? records : [records];
        for (const r of list) store.set(r.id, structuredClone(r));
        return { error: null };
      },
      delete() {
        return {
          async in(col, ids) {
            for (const [k, row] of [...store.entries()]) {
              if (ids.includes(row[col])) store.delete(k);
            }
            return { error: null };
          }
        };
      }
    };
  }

  return { from };
}

async function startHydrationTestServer({ storage = null, clockRef = { nowMs: Date.parse('2026-12-20T12:00:00.000Z') } } = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-s73-api-'));
  const bundle = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: 'stage73-device-token',
    dashboardPasscode: 'stage73-passcode',
    dashboardSessionSecret: 'stage73-session-secret',
    storageBackend: storage ? 'supabase' : 'json',
    storageFile: path.join(tmpDir, 'store.json'),
    storage,
    hydrationNowFn: () => clockRef.nowMs,
    defaultDeviceId: 'CHITTI_001',
    defaultTimezone: 'Asia/Kolkata'
  });

  const server = await new Promise((resolve) => {
    const s = bundle.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function req(method, urlPath, { body, headers = {} } = {}) {
    const hasBody = body !== undefined;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: hasBody ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }

  const login = await req('POST', '/api/auth/login', { body: { passcode: 'stage73-passcode' } });
  const dashHeaders = { Authorization: `Bearer ${login.data.token}` };
  const devHeaders = { 'x-device-token': 'stage73-device-token' };

  return {
    req,
    dashHeaders,
    devHeaders,
    clockRef,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  };
}

async function runHydrationApiSuite({ storage = null, clockRef, label }) {
  const srv = await startHydrationTestServer({ storage, clockRef });
  try {
    // 1. Unauthorized requests rejected
    const unauthGet = await srv.req('GET', '/api/hydration');
    assert.equal(unauthGet.status, 401, `${label}: unauth GET rejected`);
    const unauthPatch = await srv.req('PATCH', '/api/hydration/config', { body: { waterGoal: 10 } });
    assert.equal(unauthPatch.status, 401, `${label}: unauth PATCH rejected`);
    const unauthPost = await srv.req('POST', '/api/hydration/intake', { body: { incrementBy: 1 } });
    assert.equal(unauthPost.status, 401, `${label}: unauth POST rejected`);
    const unauthStatus = await srv.req('GET', '/api/hydration/status');
    assert.equal(unauthStatus.status, 401, `${label}: unauth status rejected`);

    // 2. Invalid device IDs & cross-device modification forbidden (403)
    const badId = await srv.req('GET', '/api/hydration?deviceId=bad%20id!', { headers: srv.dashHeaders });
    assert.equal(badId.status, 400);
    assert.equal(badId.data.error.code, 'INVALID_DEVICE_ID');

    const crossGet = await srv.req('GET', '/api/hydration?deviceId=CHITTI_002', { headers: srv.dashHeaders });
    assert.equal(crossGet.status, 403);
    assert.equal(crossGet.data.error.code, 'DEVICE_ACCESS_FORBIDDEN');

    const crossPatch = await srv.req('PATCH', '/api/hydration/config', {
      headers: srv.dashHeaders,
      body: { deviceId: 'CHITTI_002', waterGoal: 10 }
    });
    assert.equal(crossPatch.status, 403);

    const crossPost = await srv.req('POST', '/api/hydration/intake', {
      headers: srv.dashHeaders,
      body: { deviceId: 'CHITTI_002', incrementBy: 1 }
    });
    assert.equal(crossPost.status, 403);

    // 3. Initial GET /api/hydration defaults in Asia/Kolkata
    const initGet = await srv.req('GET', '/api/hydration', { headers: srv.dashHeaders });
    assert.equal(initGet.status, 200);
    assert.equal(initGet.data.ok, true);
    assert.equal(initGet.data.timezone, 'Asia/Kolkata');
    assert.equal(initGet.data.config.waterGoal, 8);
    assert.equal(initGet.data.config.waterIntervalMinutes, 60);
    assert.equal(initGet.data.config.waterStartHour, 9);
    assert.equal(initGet.data.config.waterEndHour, 21);
    assert.equal(initGet.data.intake.waterCount, 0);
    assert.equal(initGet.data.intake.waterDate, '2026-12-20');

    // 4. Configuration validation boundaries
    for (const badBody of [
      {},
      [],
      { waterGoal: 0 },
      { waterGoal: 51 },
      { waterGoal: 8.5 },
      { waterIntervalMinutes: 14 },
      { waterIntervalMinutes: 721 },
      { waterStartHour: -1 },
      { waterStartHour: 24 },
      { waterStartHour: 20, waterEndHour: 10 },
      { waterReminderEnabled: 'yes' },
      { waterCount: 5 },
      { unknownSetting: true }
    ]) {
      const badCfg = await srv.req('PATCH', '/api/hydration/config', {
        headers: srv.dashHeaders,
        body: badBody
      });
      assert.equal(badCfg.status, 400, `${label}: rejected invalid config ${JSON.stringify(badBody)}`);
    }

    // 5. Valid config update & intake validation
    const cfgRes = await srv.req('PATCH', '/api/hydration/config', {
      headers: srv.dashHeaders,
      body: {
        waterGoal: 10,
        waterIntervalMinutes: 45,
        waterStartHour: 8,
        waterEndHour: 22,
        waterReminderEnabled: true,
        persistentUntilTouch: true
      }
    });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.data.config.waterGoal, 10);
    assert.equal(cfgRes.data.config.waterIntervalMinutes, 45);
    assert.equal(cfgRes.data.config.waterStartHour, 8);
    assert.equal(cfgRes.data.config.waterEndHour, 22);

    for (const badIntake of [
      { incrementBy: 0 },
      { incrementBy: 21 },
      { incrementBy: 'two' },
      { waterCount: -1 },
      { waterCount: 101 },
      { waterCount: 2, incrementBy: 1 },
      { waterDate: '20-12-2026' },
      { badField: 1 }
    ]) {
      const r = await srv.req('POST', '/api/hydration/intake', {
        headers: srv.dashHeaders,
        body: badIntake
      });
      assert.equal(r.status, 400, `${label}: rejected invalid intake ${JSON.stringify(badIntake)}`);
    }

    // 6. Intake increments, idempotency (sequential + concurrent double-click) & concurrent unique increments
    const idemSeq1 = await srv.req('POST', '/api/hydration/intake', {
      headers: { ...srv.dashHeaders, 'Idempotency-Key': 'tap-key-1' },
      body: { incrementBy: 1 }
    });
    assert.equal(idemSeq1.status, 201);
    assert.equal(idemSeq1.data.intake.waterCount, 1);
    assert.equal(idemSeq1.data.deduplicated, false);

    const idemSeqReplay = await srv.req('POST', '/api/hydration/intake', {
      headers: { ...srv.dashHeaders, 'Idempotency-Key': 'tap-key-1' },
      body: { incrementBy: 1 }
    });
    assert.equal(idemSeqReplay.status, 200);
    assert.equal(idemSeqReplay.data.intake.waterCount, 1);
    assert.equal(idemSeqReplay.data.deduplicated, true);

    // Concurrent duplicate key
    const [dupA, dupB] = await Promise.all([
      srv.req('POST', '/api/hydration/intake', {
        headers: { ...srv.dashHeaders, 'Idempotency-Key': 'dbl-click-1' },
        body: { incrementBy: 1 }
      }),
      srv.req('POST', '/api/hydration/intake', {
        headers: { ...srv.dashHeaders, 'Idempotency-Key': 'dbl-click-1' },
        body: { incrementBy: 1 }
      })
    ]);
    assert.equal(dupA.data.intake.waterCount, 2);
    assert.equal(dupB.data.intake.waterCount, 2);

    // Concurrent distinct increments (3 x +1 -> total 5)
    await Promise.all([
      srv.req('POST', '/api/hydration/intake', { headers: srv.dashHeaders, body: {} }),
      srv.req('POST', '/api/hydration/intake', { headers: srv.dashHeaders, body: { incrementBy: 1 } }),
      srv.req('POST', '/api/hydration/intake', { headers: srv.dashHeaders, body: { incrementBy: 1 } })
    ]);

    const statusRes = await srv.req('GET', '/api/hydration/status', { headers: srv.dashHeaders });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.status.waterCount, 5);
    assert.equal(statusRes.data.status.waterGoal, 10);
    assert.equal(statusRes.data.status.remainingGlasses, 5);
    assert.equal(statusRes.data.status.progressPct, 50);
    assert.equal(statusRes.data.status.goalReached, false);

    // 7. Config/intake separation: updating goal preserves waterCount = 5
    const cfgUpdate2 = await srv.req('PATCH', '/api/hydration/config', {
      headers: srv.dashHeaders,
      body: { waterGoal: 5 }
    });
    assert.equal(cfgUpdate2.status, 200);
    assert.equal(cfgUpdate2.data.intake.waterCount, 5);
    assert.equal(cfgUpdate2.data.intake.goalReached, true);

    // 8. Firmware heartbeat status (waterCount: 0, waterGoal: 8) must NOT overwrite server hydration state
    const hb = await srv.req('POST', '/api/device/heartbeat', {
      headers: srv.devHeaders,
      body: {
        deviceId: 'CHITTI_001',
        emotion: 'HAPPY',
        page: 'FACE',
        sleeping: false,
        wifiConnected: true,
        waterCount: 0,
        waterGoal: 8
      }
    });
    assert.equal(hb.status, 200);
    const afterHb = await srv.req('GET', '/api/hydration/status?refresh=1', { headers: srv.dashHeaders });
    assert.equal(afterHb.data.status.waterGoal, 5);
    assert.equal(afterHb.data.status.waterCount, 5);

    // 9. Asia/Kolkata date rollover: advance from 2026-12-20 17:30 IST -> 2026-12-21 00:05 IST (18:35 UTC)
    srv.clockRef.nowMs = Date.parse('2026-12-20T18:35:00.000Z');
    const rolloverStatus = await srv.req('GET', '/api/hydration/status', { headers: srv.dashHeaders });
    assert.equal(rolloverStatus.status, 200);
    assert.equal(rolloverStatus.data.status.waterDate, '2026-12-21');
    assert.equal(rolloverStatus.data.status.waterCount, 0);
    assert.equal(rolloverStatus.data.status.waterGoal, 5);

    const nextDayLog = await srv.req('POST', '/api/hydration/intake', {
      headers: srv.dashHeaders,
      body: { incrementBy: 1 }
    });
    assert.equal(nextDayLog.status, 201);
    assert.equal(nextDayLog.data.intake.waterDate, '2026-12-21');
    assert.equal(nextDayLog.data.intake.waterCount, 1);
    assert.equal(nextDayLog.data.config.waterIntervalMinutes, 45);
  } finally {
    await srv.close();
  }
}

test('Stage 7.3: Hydration API complete lifecycle on JsonStorageService', async () => {
  await runHydrationApiSuite({
    clockRef: { nowMs: Date.parse('2026-12-20T12:00:00.000Z') },
    label: 'JsonStorageService'
  });
});

test('Stage 7.3: Hydration API complete lifecycle on SupabaseStorageService', async () => {
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const stubClient = createSupabaseStub();
  const storage = new SupabaseStorageService({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'stub-service-role-key',
    logger,
    client: stubClient
  });
  await runHydrationApiSuite({
    storage,
    clockRef: { nowMs: Date.parse('2026-12-20T12:00:00.000Z') },
    label: 'SupabaseStorageService'
  });
});
