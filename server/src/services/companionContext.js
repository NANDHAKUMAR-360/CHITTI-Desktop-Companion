const { getZonedParts } = require('./scheduleService');

function describeWeatherCode(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) return 'unknown';
  if (code === 0) return 'Clear sky';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Cloudy';
}

function getDayPeriod(hour) {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'late night';
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Builds a unified, compact real-world context snapshot for Gemini and UI from
 * system clock, ESP32 telemetry, calendar/reminder state, and session/wake flags.
 */
async function buildCompanionContext({
  deviceId,
  deviceService,
  scheduleService,
  config,
  wakeOverrideActive = false,
  now = new Date()
}) {
  const tz = config.defaultTimezone || 'Asia/Kolkata';
  const zoned = getZonedParts(now, tz);
  const tomorrowStr = addDays(zoned.dateStr, 1);
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayWeekday = weekdayNames[zoned.weekday] || 'Today';
  const dayPeriod = getDayPeriod(zoned.hour);

  const [device, schedule] = await Promise.all([
    deviceService.getDeviceStatus(deviceId).catch(() => null),
    scheduleService.getScheduleSnapshot(deviceId).catch(() => null)
  ]);

  const status = device?.status || null;
  const events = Array.isArray(schedule?.calendarEvents) ? schedule.calendarEvents : [];
  const reminders = Array.isArray(schedule?.reminders) ? schedule.reminders : [];

  const todayMmDd = zoned.dateStr.slice(5);
  const tomorrowMmDd = tomorrowStr.slice(5);

  const todayEvents = events
    .filter((e) => e.date === zoned.dateStr || (e.repeat === 'YEARLY' && e.date?.slice(5) === todayMmDd) || e.repeat === 'DAILY')
    .slice(0, 4);

  const tomorrowEvents = events
    .filter((e) => e.date === tomorrowStr || (e.repeat === 'YEARLY' && e.date?.slice(5) === tomorrowMmDd) || e.repeat === 'DAILY')
    .slice(0, 4);

  const activeReminders = reminders.filter((r) => r.enabled).slice(0, 5);
  const weatherAvailable = Boolean(status?.weatherOK && typeof status?.wxTemp === 'number');
  const weatherCondition = weatherAvailable ? describeWeatherCode(status.wxCode) : null;

  const lines = [
    `Local Time (${tz}): ${zoned.dateStr} (${todayWeekday}), ${zoned.timeStr} (${dayPeriod})`
  ];

  if (device && device.registered && status) {
    lines.push(
      `ESP32 Companion (${deviceId}): ${device.online ? 'ONLINE' : 'OFFLINE'}, current OLED emotion=${status.emotion || 'UNKNOWN'}, page=${status.page || 'FACE'}, sleeping=${Boolean(status.sleeping)}, nightMode=${Boolean(status.nightNow)}, wakeOverride=${Boolean(wakeOverrideActive)}, water=${status.waterCount ?? 0}/${status.waterGoal ?? 8} glasses`
    );
    if (weatherAvailable) {
      lines.push(
        `Live Weather Telemetry: ${status.wxTemp.toFixed(1)} C, ${weatherCondition}, humidity ${status.wxHumidity ?? '--'}%`
      );
    } else {
      lines.push('Live Weather Telemetry: currently unavailable on ESP32.');
    }
    if (status.todayHasOcc && status.occasion) {
      lines.push(`Firmware Special Day: ${status.occasion}`);
    }
  } else {
    lines.push(`ESP32 Companion (${deviceId}): offline / no live sensor telemetry yet.`);
  }

  lines.push(
    todayEvents.length > 0
      ? `Today Calendar Events: ${todayEvents.map((e) => `${e.time || 'all-day'} ${e.title}${e.personName ? ` (${e.personName})` : ''}`).join('; ')}`
      : 'Today Calendar Events: none scheduled.'
  );

  lines.push(
    tomorrowEvents.length > 0
      ? `Tomorrow Calendar Events: ${tomorrowEvents.map((e) => `${e.time || 'all-day'} ${e.title}${e.personName ? ` (${e.personName})` : ''}`).join('; ')}`
      : 'Tomorrow Calendar Events: none scheduled.'
  );

  lines.push(
    activeReminders.length > 0
      ? `Active Reminders: ${activeReminders.map((r) => `${r.title} (${r.type} @ ${r.startTime})`).join('; ')}`
      : 'Active Reminders: none enabled.'
  );

  const summary = {
    deviceId,
    timezone: tz,
    localDate: zoned.dateStr,
    localTime: zoned.timeStr,
    weekday: todayWeekday,
    dayPeriod,
    deviceOnline: Boolean(device?.online),
    sleeping: Boolean(status?.sleeping),
    nightNow: Boolean(status?.nightNow),
    emotion: status?.emotion || 'NEUTRAL',
    page: status?.page || 'FACE',
    weather: {
      available: weatherAvailable,
      tempC: weatherAvailable ? Number(status.wxTemp.toFixed(1)) : null,
      condition: weatherCondition,
      humidity: weatherAvailable ? (status.wxHumidity ?? null) : null
    },
    water: {
      count: status?.waterCount ?? 0,
      goal: status?.waterGoal ?? 8
    },
    todayEventCount: todayEvents.length,
    tomorrowEventCount: tomorrowEvents.length,
    activeReminderCount: activeReminders.length,
    nextEventTitle: todayEvents[0]?.title || tomorrowEvents[0]?.title || null,
    nextReminderTitle: activeReminders[0]?.title || null,
    specialOccasion: status?.todayHasOcc && status?.occasion ? status.occasion : null
  };

  return {
    device,
    zoned,
    summary,
    contextBlock: lines.join('\n')
  };
}

/**
 * Classifies an incoming smart-companion turn into a canonical route category
 * without duplicating existing actionPlanner or emotionEngine logic.
 */
function classifyRequestRoute({ userMessage = '', actionType = 'NONE', recommendedPage = 'NONE' } = {}) {
  const lower = String(userMessage).toLowerCase();

  if (actionType === 'WAKE' || actionType === 'SLEEP') {
    return 'WAKE_SLEEP';
  }
  if (actionType === 'EMOTION') {
    return 'EMOTION';
  }
  if (
    recommendedPage === 'CLOCK' ||
    recommendedPage === 'WEATHER' ||
    actionType === 'PAGE' && (recommendedPage === 'CLOCK' || recommendedPage === 'WEATHER') ||
    /\b(time|clock|weather|temperature|mazhai|mani enna|neram)\b/i.test(lower)
  ) {
    return 'TIME_WEATHER';
  }
  if (
    recommendedPage === 'TODAY' ||
    /\b(calendar|schedule|event|reminder|remind|birthday|anniversary|tomorrow|today'?s|assignment|innaiku.*special|நாளை|நினைவூட்ட)\b/i.test(lower)
  ) {
    return 'CALENDAR_REMINDER';
  }
  if (
    recommendedPage === 'WATERLOG' ||
    /\b(water|hydrat|thanni|glasses|daily briefing|my day|routine)\b/i.test(lower)
  ) {
    return 'DAILY_ASSISTANT';
  }
  if (
    /\b(motivat|encourage|tired|exhausted|stressed|give up|low mood|kashtama|bayama|bore da|hectic)\b/i.test(lower)
  ) {
    return 'MOTIVATION';
  }
  return 'CONVERSATION';
}

module.exports = {
  buildCompanionContext,
  classifyRequestRoute,
  describeWeatherCode,
  getDayPeriod
};
