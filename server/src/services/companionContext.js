const { getZonedParts, doesCalendarEventMatchDate } = require('./scheduleService');

function classifyWeatherCode(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return { code: null, condition: 'unknown', category: 'UNKNOWN' };
  }
  const c = Math.trunc(code);
  if (c === 0) return { code: c, condition: 'Clear sky', category: 'CLEAR' };
  if (c === 1) return { code: c, condition: 'Mainly clear', category: 'MAINLY_CLEAR' };
  if (c === 2) return { code: c, condition: 'Partly cloudy', category: 'PARTLY_CLOUDY' };
  if (c === 3) return { code: c, condition: 'Overcast', category: 'OVERCAST' };
  if (c === 45 || c === 48) return { code: c, condition: 'Foggy', category: 'FOG' };
  if (c >= 51 && c <= 57) return { code: c, condition: 'Drizzle', category: 'DRIZZLE' };
  if (c >= 61 && c <= 67) return { code: c, condition: 'Rain', category: 'RAIN' };
  if (c >= 71 && c <= 77) return { code: c, condition: 'Snow', category: 'SNOW' };
  if (c >= 80 && c <= 82) return { code: c, condition: 'Showers', category: 'RAIN' };
  if (c === 85 || c === 86) return { code: c, condition: 'Snow showers', category: 'SNOW' };
  if (c >= 95 && c <= 99) return { code: c, condition: 'Thunderstorm', category: 'THUNDERSTORM' };
  return { code: c, condition: 'Cloudy', category: 'OVERCAST' };
}

function describeWeatherCode(code) {
  return classifyWeatherCode(code).condition;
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

function formatDurationCompact(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

/**
 * Builds a unified, compact real-world context snapshot for Gemini and UI from
 * system clock, ESP32 telemetry, recent command state, calendar/reminders, and wake flags.
 */
async function buildCompanionContext({
  deviceId,
  deviceService,
  scheduleService,
  commandService = null,
  config,
  wakeOverrideActive = false,
  resolveWakeOverride = null,
  now = new Date()
}) {
  const tz = config.defaultTimezone || 'Asia/Kolkata';
  const zoned = getZonedParts(now, tz);
  const tomorrowStr = addDays(zoned.dateStr, 1);
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayWeekday = weekdayNames[zoned.weekday] || 'Today';
  const dayPeriod = getDayPeriod(zoned.hour);

  let telemetryUnavailable = false;
  let scheduleUnavailable = false;
  let [device, schedule, recentCommands, pendingCommands] = await Promise.all([
    deviceService.getDeviceStatus(deviceId, { refresh: true }).catch(() => {
      telemetryUnavailable = true;
      return null;
    }),
    scheduleService.getScheduleSnapshot(deviceId).catch(() => {
      scheduleUnavailable = true;
      return null;
    }),
    commandService
      ? commandService.getRecentCommands(deviceId, 5, { refresh: true }).catch(() => [])
      : Promise.resolve([]),
    commandService && typeof resolveWakeOverride === 'function'
      ? commandService.getPendingCommands(deviceId, { markDelivered: false, refresh: true }).catch(() => [])
      : Promise.resolve([])
  ]);

  // Close rare Promise.all race where a command ACK completed just after device status read
  if (device?.online && device?.status?.sleeping === true && Array.isArray(recentCommands)) {
    const devSeenMs = device.lastSeenAt ? Date.parse(device.lastSeenAt) : NaN;
    const ackedWakeNewerThanDevice = recentCommands.some((c) => {
      if (c.type !== 'WAKE' || c.status !== 'ACKNOWLEDGED' || !c.acknowledgedAt) return false;
      const ackMs = Date.parse(c.acknowledgedAt);
      return Number.isFinite(ackMs) && (!Number.isFinite(devSeenMs) || ackMs > devSeenMs);
    });
    if (ackedWakeNewerThanDevice) {
      const refreshedDevice = await deviceService.getDeviceStatus(deviceId, { refresh: true }).catch(() => null);
      if (refreshedDevice) {
        device = refreshedDevice;
      }
    }
  }

  const effectiveWakeOverride = typeof resolveWakeOverride === 'function'
    ? Boolean(resolveWakeOverride({ device, recentCommands, pendingCommands }))
    : Boolean(wakeOverrideActive);

  const status = device?.status || null;
  const lastCommand = Array.isArray(recentCommands) && recentCommands.length > 0 ? recentCommands[0] : null;
  const events = Array.isArray(schedule?.calendarEvents) ? schedule.calendarEvents : [];
  const reminders = Array.isArray(schedule?.reminders) ? schedule.reminders : [];

  const todayEvents = events
    .filter((e) => doesCalendarEventMatchDate(e, zoned.dateStr))
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    .slice(0, 4);

  const tomorrowEvents = events
    .filter((e) => doesCalendarEventMatchDate(e, tomorrowStr))
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    .slice(0, 4);

  const activeReminders = reminders.filter((r) => r.enabled).slice(0, 5);
  const deviceOnline = Boolean(device?.online);
  const weatherAvailable = Boolean(status?.weatherOK && typeof status?.wxTemp === 'number');
  const weatherCondition = weatherAvailable ? describeWeatherCode(status.wxCode) : null;
  const offlineDurationMs = device && device.registered && !deviceOnline
    ? (typeof device.statusAgeMs === 'number' ? device.statusAgeMs : null)
    : 0;
  const offlineDurationLabel = offlineDurationMs ? formatDurationCompact(offlineDurationMs) : null;
  const lastInteractionLabel = typeof status?.lastInteractionMs === 'number'
    ? formatDurationCompact(status.lastInteractionMs)
    : null;

  const lines = [
    `Local Time (${tz}): ${zoned.dateStr} (${todayWeekday}), ${zoned.timeStr} (${dayPeriod})`
  ];

  if (device && device.registered && status) {
    if (deviceOnline) {
      const isSleeping = Boolean(status.sleeping);
      lines.push(`ESP32 Connectivity (${deviceId}): ONLINE (Wi-Fi and backend heartbeat active)`);
      lines.push(
        `Physical OLED State: ${isSleeping ? 'SLEEPING (sleeping=true — eyes closed on OLED, NOT awake)' : 'AWAKE (sleeping=false — eyes open on OLED)'}`
      );
      lines.push(
        `Emotion: ${status.emotion || 'UNKNOWN'}, Page: ${status.page || 'FACE'}, nightMode=${Boolean(status.nightNow)}, wakeOverride=${effectiveWakeOverride}, water=${status.waterCount ?? 0}/${status.waterGoal ?? 8} glasses${lastInteractionLabel ? `, lastTouch/Interaction=${lastInteractionLabel} ago` : ''}`
      );
      if (isSleeping) {
        lines.push(
          'SLEEPING ACCURACY GUARD: Live hardware telemetry confirms sleeping=true. ONLINE means network connectivity only — the physical CHITTI OLED is currently SLEEPING, NOT awake. Do NOT claim CHITTI is awake or active physically; report the sleeping state honestly unless executing an authorized WAKE action right now.'
        );
      }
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
      lines.push(
        `ESP32 Companion (${deviceId}): OFFLINE (last seen ${device.lastSeenAt || 'unknown'}${offlineDurationLabel ? `, ${offlineDurationLabel} ago` : ''}). STALE/HISTORICAL last-known state: emotion=${status.emotion || 'UNKNOWN'}, page=${status.page || 'FACE'}, sleeping=${Boolean(status.sleeping)}, water=${status.waterCount ?? 0}/${status.waterGoal ?? 8}.`
      );
      lines.push(
        'OFFLINE ACCURACY GUARD: The physical ESP32 hardware is currently OFFLINE. Do NOT claim the OLED is currently displaying that emotion/page or that CHITTI is currently awake/sleeping physically right now.'
      );
      if (weatherAvailable) {
        lines.push(
          `Historical Weather Snapshot (${offlineDurationLabel || 'stale'} ago — NOT live): ${status.wxTemp.toFixed(1)} C, ${weatherCondition}, humidity ${status.wxHumidity ?? '--'}%`
        );
      } else {
        lines.push('Weather Telemetry: unavailable (ESP32 offline).');
      }
    }
  } else if (telemetryUnavailable) {
    lines.push(
      `ESP32 Companion (${deviceId}): LIVE TELEMETRY UNAVAILABLE (backend could not verify device status right now). HONESTY GUARD: Do NOT claim the ESP32 is online, offline, awake, or sleeping — tell the user status could not be checked temporarily.`
    );
  } else {
    lines.push(`ESP32 Companion (${deviceId}): OFFLINE / no live sensor telemetry yet.`);
  }

  if (lastCommand) {
    lines.push(
      `Last Hardware Command: ${lastCommand.type}${lastCommand.payload?.emotion ? `(${lastCommand.payload.emotion})` : ''} -> status=${lastCommand.status}`
    );
  }

  if (scheduleUnavailable) {
    lines.push(
      'Calendar & Reminders: temporarily unavailable (backend could not load calendar or reminders right now — communicate this honestly and do NOT claim there are no scheduled events).'
    );
  } else {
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
  }

  const summary = {
    deviceId,
    timezone: tz,
    localDate: zoned.dateStr,
    localTime: zoned.timeStr,
    weekday: todayWeekday,
    dayPeriod,
    telemetryUnavailable,
    scheduleUnavailable,
    deviceOnline,
    wakeOverrideActive: effectiveWakeOverride,
    lastSeenAt: device?.lastSeenAt || null,
    offlineDurationMs,
    offlineDurationLabel,
    sleeping: deviceOnline ? Boolean(status?.sleeping) : false,
    nightNow: deviceOnline ? Boolean(status?.nightNow) : false,
    emotion: deviceOnline ? (status?.emotion || 'NEUTRAL') : 'NEUTRAL',
    page: deviceOnline ? (status?.page || 'FACE') : 'FACE',
    lastInteractionMs: deviceOnline && typeof status?.lastInteractionMs === 'number' ? status.lastInteractionMs : null,
    lastCommand: lastCommand
      ? {
          id: lastCommand.id,
          type: lastCommand.type,
          status: lastCommand.status,
          createdAt: lastCommand.createdAt || null,
          acknowledgedAt: lastCommand.acknowledgedAt || null
        }
      : null,
    weather: {
      available: deviceOnline && weatherAvailable,
      stale: !deviceOnline && weatherAvailable,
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
    specialOccasion: deviceOnline && status?.todayHasOcc && status?.occasion ? status.occasion : null
  };

  return {
    device,
    recentCommands,
    pendingCommands,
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
  classifyWeatherCode,
  describeWeatherCode,
  getDayPeriod
};
