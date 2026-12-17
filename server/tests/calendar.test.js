const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { getZonedParts, zonedDateTimeToEpochMs } = require('../src/services/scheduleService');

const DEVICE_TOKEN = 'test-chitti-device-token-123456';
const PASSCODE = 'chitti-pass-310';

async function startCalendarServer({ storageFile, tmpDir } = {}) {
  const dir = tmpDir || await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-cal-'));
  const file = storageFile || path.join(dir, 'store.json');

  const { app, storage, scheduleService } = createApp({
    port: 0,
    logLevel: 'error',
    deviceToken: DEVICE_TOKEN,
    dashboardPasscode: PASSCODE,
    deviceOfflineThresholdMs: 5000,
    storageFile: file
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
    return { status: res.status, data };
  }

  async function close({ cleanup = true } = {}) {
    scheduleService.stopScheduler();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    if (cleanup) await fs.rm(dir, { recursive: true, force: true });
  }

  return { req, close, scheduleService, storageFile: file, tmpDir: dir };
}

test('Session token remains valid across backend restart when DASHBOARD_SESSION_SECRET is auto-persisted', async () => {
  const srv1 = await startCalendarServer();
  try {
    const login = await srv1.req('POST', '/api/auth/login', { body: { passcode: PASSCODE } });
    assert.equal(login.status, 200);
    const token = login.data.token;
    await srv1.close({ cleanup: false });

    const srv2 = await startCalendarServer({ storageFile: srv1.storageFile, tmpDir: srv1.tmpDir });
    try {
      const sess = await srv2.req('GET', '/api/auth/session', {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(sess.status, 200);
      assert.equal(sess.data.authenticated, true);

      const dash = await srv2.req('GET', '/api/dashboard/status', {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(dash.status, 200);
    } finally {
      await srv2.close({ cleanup: true });
    }
  } catch (err) {
    await fs.rm(srv1.tmpDir, { recursive: true, force: true });
    throw err;
  }
});

test('Asia/Kolkata timezone conversion and 2026-2027 Calendar Event CRUD with persistence', async () => {
  const epoch = zonedDateTimeToEpochMs('2026-12-17', '14:30', 'Asia/Kolkata');
  const parts = getZonedParts(new Date(epoch), 'Asia/Kolkata');
  assert.equal(parts.dateStr, '2026-12-17');
  assert.equal(parts.timeStr, '14:30');
  assert.equal(new Date(epoch).toISOString(), '2026-12-17T09:00:00.000Z');

  const srv = await startCalendarServer();
  try {
    const login = await srv.req('POST', '/api/auth/login', { body: { passcode: PASSCODE } });
    const authHeaders = { Authorization: `Bearer ${login.data.token}` };

    // Reject invalid calendar date
    const badDate = await srv.req('POST', '/api/calendar/events', {
      headers: authHeaders,
      body: {
        title: 'Invalid Date',
        type: 'PERSONAL',
        date: '2026-02-30',
        time: '10:00'
      }
    });
    assert.equal(badDate.status, 400);

    // Create 2026 and 2027 events
    const ev2026 = await srv.req('POST', '/api/calendar/events', {
      headers: authHeaders,
      body: {
        title: 'Project Demo',
        type: 'PERSONAL',
        date: '2026-12-20',
        time: '11:00',
        description: 'CHITTI Stage 3.1 review',
        personName: 'Nandh',
        repeat: 'NONE',
        reminderEnabled: true,
        reminderMinutesBefore: 15
      }
    });
    assert.equal(ev2026.status, 201);
    assert.equal(ev2026.data.event.syncStatus, 'DEVICE_OFFLINE');

    const ev2027 = await srv.req('POST', '/api/calendar/events', {
      headers: authHeaders,
      body: {
        title: 'Best Friend Birthday',
        type: 'BIRTHDAY',
        date: '2027-08-15',
        time: '09:00',
        personName: 'Raj',
        repeat: 'YEARLY',
        reminderEnabled: false
      }
    });
    assert.equal(ev2027.status, 201);

    // Search & filter
    const list2027 = await srv.req('GET', '/api/calendar/events?year=2027&q=Raj', { headers: authHeaders });
    assert.equal(list2027.status, 200);
    assert.equal(list2027.data.events.length, 1);
    assert.equal(list2027.data.events[0].title, 'Best Friend Birthday');

    // Update
    const updated = await srv.req('PUT', `/api/calendar/events/${ev2026.data.event.id}`, {
      headers: authHeaders,
      body: { title: 'Project Demo Updated', time: '16:30' }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.event.title, 'Project Demo Updated');
    assert.equal(updated.data.event.time, '16:30');

    // Delete
    const del = await srv.req('DELETE', `/api/calendar/events/${ev2026.data.event.id}`, {
      headers: authHeaders
    });
    assert.equal(del.status, 200);

    const remaining = await srv.req('GET', '/api/calendar/events', { headers: authHeaders });
    assert.equal(remaining.data.events.length, 1);
  } finally {
    await srv.close();
  }
});

test('Reminder scheduler fires once per slot, survives restarts without duplicating, and tracks device ACK', async () => {
  const srv1 = await startCalendarServer();
  try {
    const login = await srv1.req('POST', '/api/auth/login', { body: { passcode: PASSCODE } });
    const authHeaders = { Authorization: `Bearer ${login.data.token}` };

    const nowParts = getZonedParts(new Date(Date.now()), 'Asia/Kolkata');

    // Create a ONE_TIME reminder scheduled for the current IST minute
    const remRes = await srv1.req('POST', '/api/calendar/reminders', {
      headers: authHeaders,
      body: {
        title: 'Hydrate',
        message: 'Time to drink water!',
        type: 'ONE_TIME',
        startDate: nowParts.dateStr,
        startTime: nowParts.timeStr,
        enabled: true,
        timezone: 'Asia/Kolkata'
      }
    });
    assert.equal(remRes.status, 201);
    const remId = remRes.data.reminder.id;

    // Run scheduler tick -> queues CUSTOM_TEXT command
    const tick1 = await srv1.scheduleService.runSchedulerTick(Date.now() + 2000);
    assert.equal(tick1.triggered.length, 1);
    const cmdId = tick1.triggered[0].commandId;

    // Restart server against same store and run tick again -> must NOT duplicate
    await srv1.close({ cleanup: false });
    const srv2 = await startCalendarServer({ storageFile: srv1.storageFile, tmpDir: srv1.tmpDir });
    try {
      const tick2 = await srv2.scheduleService.runSchedulerTick(Date.now() + 3000);
      assert.equal(tick2.triggered.length, 0);

      // Device comes online via sync -> gets DELIVERED -> ACKs -> reminder shows ACKNOWLEDGED
      const sync1 = await srv2.req('POST', '/api/device/sync', {
        headers: { Authorization: `Bearer ${DEVICE_TOKEN}` },
        body: {
          deviceId: 'CHITTI_001',
          emotion: 'NEUTRAL',
          sleeping: false,
          wifiConnected: true,
          waterCount: 1,
          waterGoal: 8,
          uptimeSec: 10
        }
      });
      assert.equal(sync1.status, 200);
      assert.equal(sync1.data.commands.length, 1);
      assert.equal(sync1.data.commands[0].id, cmdId);

      const remsDelivered = await srv2.req('GET', '/api/calendar/reminders', { headers: authHeaders });
      const r1 = remsDelivered.data.reminders.find((r) => r.id === remId);
      assert.equal(r1.syncStatus, 'DELIVERED');
      assert.equal(r1.triggerCount, 1);

      await srv2.req('POST', '/api/device/sync', {
        headers: { Authorization: `Bearer ${DEVICE_TOKEN}` },
        body: {
          deviceId: 'CHITTI_001',
          emotion: 'HAPPY',
          sleeping: false,
          wifiConnected: true,
          waterCount: 1,
          waterGoal: 8,
          uptimeSec: 12,
          acknowledgedIds: [cmdId]
        }
      });

      const remsAcked = await srv2.req('GET', '/api/calendar/reminders', { headers: authHeaders });
      const r2 = remsAcked.data.reminders.find((r) => r.id === remId);
      assert.equal(r2.syncStatus, 'ACKNOWLEDGED');
    } finally {
      await srv2.close({ cleanup: true });
    }
  } catch (err) {
    await fs.rm(srv1.tmpDir, { recursive: true, force: true });
    throw err;
  }
});
