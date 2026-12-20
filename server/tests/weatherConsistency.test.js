const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createApp } = require('../src/app');
const { JsonStorageService } = require('../src/services/storageService');
const { classifyWeatherCode, describeWeatherCode } = require('../src/services/companionContext');
const { createLogger } = require('../src/utils/logger');

const TEST_ENV = {
  port: 0,
  nodeEnv: 'test',
  deviceToken: 'wx-test-device-token',
  defaultDeviceId: 'CHITTI_001',
  defaultTimezone: 'Asia/Kolkata',
  dashboardPasscode: 'wx-test-passcode',
  dashboardSessionSecret: 'wx-test-session-secret',
  geminiApiKey: '',
  enableReminderScheduler: false,
  logLevel: 'error'
};

test('WMO weather codes map consistently across backend, frontend helper, and firmware source', async () => {
  const feWeather = await import(
    pathToFileURL(path.resolve(__dirname, '../../client/src/utils/weather.js')).href
  );
  const inoSrc = await fs.readFile(path.resolve(__dirname, '../../chitti_ai.ino'), 'utf8');

  const cases = [
    [0, 'Clear sky', 'CLEAR'],
    [1, 'Mainly clear', 'MAINLY_CLEAR'],
    [2, 'Partly cloudy', 'PARTLY_CLOUDY'],
    [3, 'Overcast', 'OVERCAST'],
    [45, 'Foggy', 'FOG'],
    [53, 'Drizzle', 'DRIZZLE'],
    [61, 'Rain', 'RAIN'],
    [71, 'Snow', 'SNOW'],
    [80, 'Showers', 'RAIN'],
    [85, 'Snow showers', 'SNOW'],
    [95, 'Thunderstorm', 'THUNDERSTORM']
  ];

  for (const [code, label, category] of cases) {
    assert.equal(describeWeatherCode(code), label);
    assert.equal(classifyWeatherCode(code).category, category);
    assert.equal(feWeather.describeWmoCode(code), label);
    assert.equal(feWeather.classifyWmoCode(code).category, category);
    assert.match(inoSrc, new RegExp(`"${label}"`));
  }

  // Ensure OLED preview draws distinct WMO icon logic rather than a static disc
  const oledSrc = await fs.readFile(
    path.resolve(__dirname, '../../client/src/utils/oledRenderer.js'),
    'utf8'
  );
  assert.match(oledSrc, /drawWeatherIconCanvas\(/);
  assert.doesNotMatch(oledSrc, /if\s*\(page\s*===\s*'WEATHER'\)\s*\{[\s\S]*?drawDisc\(ctx,\s*22,\s*20,\s*7\)/);
});

test('Device sync & dashboard status enrich WMO condition and purge stale weather when weatherOK=false', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'chitti-wx-'));
  const storePath = path.join(tmpDir, 'store.json');
  const appRes = createApp({
    ...TEST_ENV,
    storage: new JsonStorageService(storePath, createLogger('error'))
  });
  await appRes.storage.init();

  const server = await new Promise((resolve) => {
    const s = appRes.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: TEST_ENV.dashboardPasscode })
    });
    const { token } = await loginRes.json();

    // 1. Device sync with WMO 0 (Clear sky, 23C)
    const s1 = await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': TEST_ENV.deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'WEATHER',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 23.1,
        wxHumidity: 65,
        wxCode: 0
      })
    });
    assert.equal(s1.status, 200);

    const dash1 = await fetch(`${baseUrl}/api/dashboard/status?light=1&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const d1Json = await dash1.json();
    assert.equal(d1Json.device.weather.available, true);
    assert.equal(d1Json.device.weather.code, 0);
    assert.equal(d1Json.device.weather.condition, 'Clear sky');
    assert.equal(d1Json.device.weather.category, 'CLEAR');

    // 2. Device sync updates to WMO 3 (Overcast, 23C)
    await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': TEST_ENV.deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'WEATHER',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 23.0,
        wxHumidity: 70,
        wxCode: 3
      })
    });
    const dash2 = await (await fetch(`${baseUrl}/api/dashboard/status?light=1&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    })).json();
    assert.equal(dash2.device.weather.code, 3);
    assert.equal(dash2.device.weather.condition, 'Overcast');
    assert.equal(dash2.device.weather.category, 'OVERCAST');

    // 3. Stale purge when weatherOK=false
    await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': TEST_ENV.deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'WEATHER',
        sleeping: false,
        wifiConnected: true,
        weatherOK: false
      })
    });
    const dash3 = await (await fetch(`${baseUrl}/api/dashboard/status?light=1&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    })).json();
    assert.equal(dash3.device.weather.available, false);
    assert.equal(dash3.device.status.wxCode, undefined);

    // 4. Invalid weather code (-1 rejected 400) & unknown positive WMO fallback (999 -> Cloudy)
    const badWx = await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': TEST_ENV.deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'WEATHER',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 23.0,
        wxHumidity: 65,
        wxCode: -1
      })
    });
    assert.equal(badWx.status, 400);

    await fetch(`${baseUrl}/api/device/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-token': TEST_ENV.deviceToken },
      body: JSON.stringify({
        deviceId: 'CHITTI_001',
        emotion: 'NEUTRAL',
        page: 'WEATHER',
        sleeping: false,
        wifiConnected: true,
        weatherOK: true,
        wxTemp: 23.0,
        wxHumidity: 65,
        wxCode: 999
      })
    });
    const dash4 = await (await fetch(`${baseUrl}/api/dashboard/status?light=1&refresh=1`, {
      headers: { Authorization: `Bearer ${token}` }
    })).json();
    assert.equal(dash4.device.weather.condition, 'Cloudy');
    assert.equal(dash4.device.weather.category, 'OVERCAST');
  } finally {
    await new Promise((r) => server.close(r));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
