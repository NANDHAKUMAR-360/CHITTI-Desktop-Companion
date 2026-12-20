const crypto = require('crypto');
const { getZonedParts, zonedDateTimeToEpochMs } = require('./scheduleService');
const {
  VALID_REMINDER_CATEGORIES,
  resolveDefaultAnimationPreset
} = require('../utils/validators');

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const ALLOWED_AI_REMINDER_TYPES = new Set([
  'ONE_TIME',
  'HOURLY',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY_BIRTHDAY'
]);

const ALLOWED_CATEGORIES = new Set(VALID_REMINDER_CATEGORIES);

const MONTH_MAP = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12
};

const WEEKDAY_MAP = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6
};

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function sanitizeText(value, maxLen = 100) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function addDaysDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > getDaysInMonth(year, month)) return false;
  return true;
}

function formatDateYmd(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatTimeHm(hour, minute) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function formatHumanTime(timeHm) {
  if (!timeHm || !/^\d{2}:\d{2}$/.test(timeHm)) return timeHm || '';
  const [hStr, mStr] = timeHm.split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}:00 ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function formatHumanDate(dateStr, todayDateStr) {
  if (!dateStr) return '';
  if (todayDateStr && dateStr === todayDateStr) return `today (${dateStr})`;
  if (todayDateStr && dateStr === addDaysDateStr(todayDateStr, 1)) return `tomorrow (${dateStr})`;
  return dateStr;
}

function normalizeTitle(rawTitle, fallback = 'Reminder') {
  let clean = sanitizeText(rawTitle, 100);
  clean = clean
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^(to|about|for|that|regarding|on)\s+/i, '')
    .replace(/[.,!?]+$/, '')
    .trim();
  if (!clean) return fallback;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function buildDedupeKey({ deviceId, title, type, startDate, startTime, repeatIntervalHours, repeatDaysOfWeek }) {
  const canonical = [
    deviceId || '',
    (title || '').toLowerCase().trim(),
    type || 'ONE_TIME',
    startDate || '',
    startTime || '',
    repeatIntervalHours || '',
    Array.isArray(repeatDaysOfWeek) ? repeatDaysOfWeek.join(',') : ''
  ].join('|');
  const hash = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
  return `ai_rem_${hash}`;
}

/**
 * Checks whether a message is a standalone confirmation, cancellation, or edit
 * of a currently active pending reminder confirmation.
 * Guarded tightly so unrelated chat messages NEVER trigger confirmation.
 */
function parseConfirmationTurn(rawMessage) {
  const trimmed = sanitizeText(rawMessage, 240);
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/[.!?]+$/g, '').trim();

  const confirmExact = new Set([
    'yes', 'yeah', 'yep', 'yup', 'confirm', 'confirmed', 'ok', 'okay', 'sure',
    'go ahead', 'do it', 'schedule it', 'save it', 'create it', 'set it',
    'yes please', 'yes confirm', 'yes schedule it', 'yes save it', 'ok confirm',
    'confirm it', 'please do', 'looks good', 'that works', 'set the reminder'
  ]);
  if (confirmExact.has(normalized)) {
    return { action: 'CONFIRM' };
  }

  const cancelExact = new Set([
    'no', 'nope', 'nah', 'cancel', 'cancel it', 'abort', 'never mind',
    'nevermind', 'forget it', 'discard', 'no thanks', 'dont schedule',
    "don't schedule", 'dont save', "don't save", 'do not schedule',
    'do not save', 'stop', 'cancel reminder'
  ]);
  if (cancelExact.has(normalized)) {
    return { action: 'CANCEL' };
  }

  // Edit title: "change title to ...", "change the title to ...", "rename it to ..."
  const titleEditMatch = trimmed.match(
    /^(?:change|update|edit|rename|set)\s+(?:the\s+)?(?:title|name|it)\s+to\s+(.+)$/i
  );
  if (titleEditMatch) {
    const newTitle = normalizeTitle(titleEditMatch[1], '');
    if (newTitle) {
      return { action: 'EDIT_TITLE', title: newTitle };
    }
  }

  // Edit time/date: "change time to 6 PM", "make it 6:30 PM", "move it to tomorrow at 9 AM"
  const timeEditMatch = trimmed.match(
    /^(?:change|update|edit|move|reschedule|make)\s+(?:the\s+)?(?:time|it|that)\s+to\s+(.+)$/i
  );
  if (timeEditMatch) {
    return { action: 'EDIT_SCHEDULE', scheduleExpr: timeEditMatch[1].trim() };
  }

  return null;
}

const WORD_NUMBERS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
  fortyfive: 45,
  fifty: 50,
  sixty: 60
};

function parseQuantityToken(tok) {
  if (!tok) return null;
  const trimmed = String(tok).trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  return Object.prototype.hasOwnProperty.call(WORD_NUMBERS, trimmed) ? WORD_NUMBERS[trimmed] : null;
}

const QTY_PATTERN = '(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty-five|forty|fifty|sixty)';

function extractRelativeOffsetMs(text) {
  let totalMinutes = 0;
  let matched = false;

  if (/\b(?:in|after)\s+(?:half\s+an\s+hour|an?\s+half\s+hour)\b/i.test(text)) {
    totalMinutes += 30;
    matched = true;
  } else if (/\b(?:in|after)\s+an?\s+hour\b/i.test(text)) {
    totalMinutes += 60;
    matched = true;
  }

  const compoundRe = new RegExp(`\\b(?:in|after)\\s+(${QTY_PATTERN})\\s*(?:h|hr|hrs|hour|hours)\\s*(?:and\\s+)?(${QTY_PATTERN})\\s*(?:m|min|mins|minute|minutes)\\b`, 'i');
  const compoundMatch = text.match(compoundRe);
  if (compoundMatch) {
    const hVal = parseQuantityToken(compoundMatch[1]);
    const mVal = parseQuantityToken(compoundMatch[2]);
    if (Number.isInteger(hVal) && Number.isInteger(mVal)) {
      totalMinutes = hVal * 60 + mVal;
      return {
        offsetMs: totalMinutes * 60 * 1000,
        raw: compoundMatch[0]
      };
    }
  }

  const hourRe = new RegExp(`\\b(?:in|after)\\s+(${QTY_PATTERN})\\s*(?:h|hr|hrs|hour|hours)\\b`, 'i');
  const hourMatch = text.match(hourRe);
  if (hourMatch) {
    const hVal = parseQuantityToken(hourMatch[1]);
    if (Number.isInteger(hVal) && hVal > 0) {
      totalMinutes += hVal * 60;
      matched = true;
    }
  }

  const minRe = new RegExp(`\\b(?:in|after)\\s+(${QTY_PATTERN})\\s*(?:m|min|mins|minute|minutes)\\b`, 'i');
  const minMatch = text.match(minRe);
  if (minMatch) {
    const mVal = parseQuantityToken(minMatch[1]);
    if (Number.isInteger(mVal) && mVal > 0) {
      totalMinutes += mVal;
      matched = true;
    }
  }

  if (!matched || totalMinutes <= 0) return null;
  if (totalMinutes > 365 * 24 * 60) return { invalidTooFar: true };

  return {
    offsetMs: totalMinutes * 60 * 1000,
    totalMinutes,
    raw: (hourMatch && hourMatch[0]) || (minMatch && minMatch[0]) || 'relative'
  };
}

function extractForDurationHint(text) {
  const re = new RegExp(`\\bfor\\s+(${QTY_PATTERN})\\s*(?:(h|hr|hrs|hour|hours)|(m|min|mins|minute|minutes))\\b`, 'i');
  const m = text.match(re);
  if (!m) return null;
  const qty = parseQuantityToken(m[1]);
  if (!Number.isInteger(qty) || qty <= 0) return null;
  const isHours = Boolean(m[2]);
  const minutes = isHours ? qty * 60 : qty;
  const label = isHours ? `${qty} ${qty === 1 ? 'hour' : 'hours'}` : `${qty} ${qty === 1 ? 'minute' : 'minutes'}`;
  return { raw: m[0], minutes, label };
}

function extractClockTime(text) {
  const lower = text.toLowerCase();
  const hasMorning = /\b(?:morning|am)\b/i.test(lower);
  const hasEveningContext = /\b(?:afternoon|evening|night|tonight|pm)\b/i.test(lower);

  if (/\b12\s*midnight\b|\bmidnight\b/i.test(lower)) {
    return { hour: 0, minute: 0, timeHm: '00:00', ambiguous: false, raw: 'midnight' };
  }
  if (/\b12\s*noon\b|\bnoon\b/i.test(lower)) {
    return { hour: 12, minute: 0, timeHm: '12:00', ambiguous: false, raw: 'noon' };
  }

  // Match explicit AM/PM: "5 PM", "5:30 PM", "10 am", "12:15pm"
  const ampmMatch = text.match(/\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)\b/i);
  if (ampmMatch) {
    let hour = Number.parseInt(ampmMatch[1], 10);
    const minute = ampmMatch[2] ? Number.parseInt(ampmMatch[2], 10) : 0;
    const isPm = /^p/i.test(ampmMatch[3]);
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    return { hour, minute, timeHm: formatTimeHm(hour, minute), ambiguous: false, raw: ampmMatch[0] };
  }

  // Match 24-hour explicit HH:MM where hour >= 13 or hour === 0 (e.g. 17:30 or 00:30)
  const h24Match = text.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (h24Match) {
    const hour = Number.parseInt(h24Match[1], 10);
    const minute = Number.parseInt(h24Match[2], 10);
    if (hour >= 13 || hour === 0) {
      return { hour, minute, timeHm: formatTimeHm(hour, minute), ambiguous: false, raw: h24Match[0] };
    }
    // 1..12 without AM/PM: check contextual clues ("morning", "tonight", "evening")
    if (hasMorning && !hasEveningContext) {
      const h = hour === 12 ? 0 : hour;
      return { hour: h, minute, timeHm: formatTimeHm(h, minute), ambiguous: false, raw: h24Match[0] };
    }
    if (hasEveningContext && !hasMorning) {
      const h = hour < 12 ? hour + 12 : hour;
      return { hour: h, minute, timeHm: formatTimeHm(h, minute), ambiguous: false, raw: h24Match[0] };
    }
    return { hour, minute, timeHm: null, ambiguous: true, raw: h24Match[0] };
  }

  // Match bare hour after "at" or "by" or "<period> at? N" or "N o'clock": e.g. "at 5", "tonight at 8", "5 o'clock"
  const bareMatch = text.match(/\b(?:at|by|around)\s+(1[0-2]|0?[1-9])(?!\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|glasses|glass|%|\/|-|\d))\b|\b(1[0-2]|0?[1-9])\s*o'clock\b/i);
  if (bareMatch) {
    const hour = Number.parseInt(bareMatch[1] || bareMatch[2], 10);
    const minute = 0;
    if (hasMorning && !hasEveningContext) {
      const h = hour === 12 ? 0 : hour;
      return { hour: h, minute, timeHm: formatTimeHm(h, minute), ambiguous: false, raw: bareMatch[0] };
    }
    if (hasEveningContext && !hasMorning) {
      const h = hour < 12 ? hour + 12 : hour;
      return { hour: h, minute, timeHm: formatTimeHm(h, minute), ambiguous: false, raw: bareMatch[0] };
    }
    return { hour, minute, timeHm: null, ambiguous: true, raw: bareMatch[0] };
  }

  return null;
}

function extractExplicitDate(text, todayParts) {
  const { year: todayYear, dateStr: todayDateStr, weekday: todayDow } = todayParts;

  // 1. YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const y = Number.parseInt(isoMatch[1], 10);
    const m = Number.parseInt(isoMatch[2], 10);
    const d = Number.parseInt(isoMatch[3], 10);
    if (!isValidCalendarDate(y, m, d)) {
      return { invalidDate: `${y}-${m}-${d}`, raw: isoMatch[0] };
    }
    return { dateStr: formatDateYmd(y, m, d), raw: isoMatch[0], explicitYear: true };
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = text.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/);
  if (dmyMatch) {
    const d = Number.parseInt(dmyMatch[1], 10);
    const m = Number.parseInt(dmyMatch[2], 10);
    const y = Number.parseInt(dmyMatch[3], 10);
    if (!isValidCalendarDate(y, m, d)) {
      return { invalidDate: `${dmyMatch[0]}`, raw: dmyMatch[0] };
    }
    return { dateStr: formatDateYmd(y, m, d), raw: dmyMatch[0], explicitYear: true };
  }

  // 3. Named month: "December 25", "December 25, 2026", "25 December", "Feb 30", "15th Jan 2027"
  const monthKeys = Object.keys(MONTH_MAP).join('|');
  const monthFirstRe = new RegExp(`\\b(${monthKeys})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`, 'i');
  const dayFirstRe = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthKeys})(?:,?\\s+(20\\d{2}))?\\b`, 'i');

  const mf = text.match(monthFirstRe);
  const df = !mf ? text.match(dayFirstRe) : null;
  if (mf || df) {
    const monthName = (mf ? mf[1] : df[2]).toLowerCase();
    const month = MONTH_MAP[monthName];
    const day = Number.parseInt(mf ? mf[2] : df[1], 10);
    const explicitYearStr = mf ? mf[3] : df[3];
    let year = explicitYearStr ? Number.parseInt(explicitYearStr, 10) : todayYear;

    // Special check for Feb 29 without explicit year -> allow leap year rollover OR reject?
    // "Feb 30" is never valid in any year.
    if (day < 1 || day > 31 || (month === 2 && day > 29) || ([4, 6, 9, 11].includes(month) && day > 30)) {
      return {
        invalidDate: `${MONTH_NAMES[month - 1]} ${day}`,
        raw: (mf || df)[0]
      };
    }

    if (explicitYearStr && !isValidCalendarDate(year, month, day)) {
      return { invalidDate: `${MONTH_NAMES[month - 1]} ${day}, ${year}`, raw: (mf || df)[0] };
    }

    if (!explicitYearStr) {
      if (month === 2 && day === 29) {
        while (!isLeapYear(year)) year += 1;
      }
      const candidate = formatDateYmd(year, month, day);
      if (candidate < todayDateStr) {
        year += 1;
        if (month === 2 && day === 29) {
          while (!isLeapYear(year)) year += 1;
        }
      }
    }

    return {
      dateStr: formatDateYmd(year, month, day),
      raw: (mf || df)[0],
      explicitYear: Boolean(explicitYearStr),
      month,
      day
    };
  }

  // 4. Relative keywords: today / tonight / tomorrow / day after tomorrow
  if (/\bday\s+after\s+tomorrow\b/i.test(text)) {
    return { dateStr: addDaysDateStr(todayDateStr, 2), raw: 'day after tomorrow', keyword: 'DAY_AFTER_TOMORROW' };
  }
  if (/\btomorrow\b/i.test(text)) {
    return { dateStr: addDaysDateStr(todayDateStr, 1), raw: 'tomorrow', keyword: 'TOMORROW' };
  }
  if (/\b(?:today|tonight)\b/i.test(text)) {
    return { dateStr: todayDateStr, raw: /\btonight\b/i.test(text) ? 'tonight' : 'today', keyword: 'TODAY' };
  }

  // 5. Named weekday: "next Friday", "this Sunday", "on Monday"
  const weekdayKeys = Object.keys(WEEKDAY_MAP).join('|');
  const wdRe = new RegExp(`\\b(?:(next|this|on|every)\\s+)?(${weekdayKeys})\\b`, 'i');
  const wdMatch = text.match(wdRe);
  if (wdMatch) {
    const qualifier = (wdMatch[1] || '').toLowerCase();
    const targetDow = WEEKDAY_MAP[wdMatch[2].toLowerCase()];
    const diff = (targetDow - todayDow + 7) % 7;

    let daysToAdd = diff;
    if (qualifier === 'next') {
      daysToAdd = diff === 0 ? 7 : diff;
    } else if (qualifier === 'this') {
      daysToAdd = diff;
    }
    return {
      dateStr: addDaysDateStr(todayDateStr, daysToAdd),
      raw: wdMatch[0],
      weekday: targetDow,
      qualifier,
      weekdayName: WEEKDAY_NAMES[targetDow]
    };
  }

  return null;
}

function extractMonthlyDay(text) {
  const match = text.match(/\bon\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i)
    || text.match(/\bevery\s+month\s+(?:on\s+(?:the\s+)?)?(\d{1,2})(?:st|nd|rd|th)?\b/i);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  if (day < 1 || day > 31) return { invalidDay: day };
  return { day, raw: match[0] };
}

function extractReminderTitle(rawMessage, phrasesToStrip = []) {
  let working = sanitizeText(rawMessage, 220);

  // Check explicit "remind me to <task>" or "remind me about <task>" or "reminder to <task>"
  for (const phrase of phrasesToStrip) {
    if (phrase) {
      const idx = working.toLowerCase().indexOf(phrase.toLowerCase());
      if (idx !== -1) {
        working = `${working.slice(0, idx)} ${working.slice(idx + phrase.length)}`;
      }
    }
  }

  working = working
    .replace(/\b(?:please|can you|could you|hey chitti|chitti|hi chitti)\b/gi, ' ')
    .replace(/\b(?:remind\s+me|set\s+(?:a\s+|an\s+)?(?:reminder|alarm)|create\s+(?:a\s+|an\s+)?(?:reminder|alarm)|add\s+(?:a\s+|an\s+)?(?:reminder|alarm)|schedule\s+(?:a\s+|an\s+)?(?:reminder|alarm)|wake\s+me\s+up)\b/gi, ' ')
    .replace(/\b(?:every\s+day|everyday|daily|every\s+weekday|every\s+week|weekly|every\s+month|monthly|every\s+year|yearly|annually)\b/gi, ' ')
    .replace(/\b(?:at|on|in|for|by|from|next|this|today|tomorrow|tonight)\b\s*$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading "to " / "about " / "for " / "my "
  working = working.replace(/^(?:to|about|for|that)\s+/i, '').trim();
  working = working.replace(/^my\s+/i, '').trim();
  // Strip dangling prepositions left after removing date/time at start/end
  working = working.replace(/\b(?:at|on|by|for)\s*$/i, '').replace(/^(?:at|on|by)\s+/i, '').trim();

  const isAlarmFallback = /\balarm\b|\bwake\s+me\s+up\b/i.test(rawMessage);
  return normalizeTitle(working, isAlarmFallback ? 'Alarm' : 'Reminder');
}

function detectHydrationConfigIntent(text, { tz, nowMs }) {
  const lower = text.toLowerCase();

  // 1. "Remind me to drink water every day at 8 AM" -> recurring DAILY reminder, NOT hydration interval config
  if (/\b(?:every\s*day|everyday|daily)\b/i.test(lower) && extractClockTime(text)) {
    return null;
  }

  const isWaterTopic = /\b(?:water|hydration|hydrate)\b/i.test(lower);
  if (!isWaterTopic) return null;

  // Stop / pause / disable water reminders
  if (/\b(?:stop|disable|turn\s+off|pause|off)\s+(?:my\s+)?water\s+reminders?\b/i.test(lower)
    || /\bwater\s+reminders?\s+(?:off|disabled)\b/i.test(lower)) {
    return {
      intentType: 'CONFIGURE_HYDRATION',
      hydrationPatch: { waterReminderEnabled: false },
      summaryText: 'Turn off water reminders'
    };
  }

  // Water goal: "Set my water goal to 10 glasses", "water goal 8"
  const goalMatch = text.match(/\bwater\s+(?:goal|target)\s+(?:to\s+|as\s+)?(-?\d+)\s*(?:glasses|glass|cups)?\b/i)
    || text.match(/\bgoal\s+(?:to\s+)?(-?\d+)\s+glasses(?:\s+of\s+water)?\b/i);
  if (goalMatch) {
    const goal = Number.parseInt(goalMatch[1], 10);
    if (goal < 1 || goal > 30) {
      return {
        intentType: 'REJECTED',
        reason: 'INVALID_HYDRATION_GOAL',
        reply: 'Daily water goal must be between 1 and 30 glasses.'
      };
    }
    return {
      intentType: 'CONFIGURE_HYDRATION',
      hydrationPatch: { waterGoal: goal },
      summaryText: `Set daily water goal to ${goal} glasses`
    };
  }

  // Water interval: "Remind me to drink water every hour", "every 2 hours", "every 45 minutes"
  const minIntervalMatch = text.match(/\bevery\s+(\d+)\s*(?:min|mins|minute|minutes)\b/i);
  const hourIntervalMatch = text.match(/\bevery\s+(?:(\d+)\s*)?(?:h|hr|hrs|hour|hours)\b/i);
  if (minIntervalMatch || hourIntervalMatch) {
    const minutes = minIntervalMatch
      ? Number.parseInt(minIntervalMatch[1], 10)
      : (hourIntervalMatch[1] ? Number.parseInt(hourIntervalMatch[1], 10) * 60 : 60);
    if (minutes < 15 || minutes > 360) {
      return {
        intentType: 'REJECTED',
        reason: 'INVALID_HYDRATION_INTERVAL',
        reply: 'Water reminder interval must be between 15 and 360 minutes.'
      };
    }
    return {
      intentType: 'CONFIGURE_HYDRATION',
      hydrationPatch: {
        waterReminderEnabled: true,
        waterIntervalMinutes: minutes
      },
      summaryText: minutes % 60 === 0
        ? `Enable water reminders every ${minutes === 60 ? 'hour' : `${minutes / 60} hours`}`
        : `Enable water reminders every ${minutes} minutes`
    };
  }

  // Start / end hours: "Start water reminders at 8 AM", "Water reminders from 8 AM to 10 PM"
  const rangeMatch = text.match(/\bfrom\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+to\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i);
  if (rangeMatch && /\bwater\b/i.test(lower)) {
    const startClock = extractClockTime(rangeMatch[1]);
    const endClock = extractClockTime(rangeMatch[2]);
    if (startClock && endClock && !startClock.ambiguous && !endClock.ambiguous) {
      if (startClock.hour >= endClock.hour) {
        return {
          intentType: 'REJECTED',
          reason: 'INVALID_HYDRATION_HOURS',
          reply: 'Water reminder start hour must be earlier than the end hour.'
        };
      }
      return {
        intentType: 'CONFIGURE_HYDRATION',
        hydrationPatch: {
          waterReminderEnabled: true,
          waterStartHour: startClock.hour,
          waterEndHour: endClock.hour
        },
        summaryText: `Enable water reminders from ${formatHumanTime(startClock.timeHm)} to ${formatHumanTime(endClock.timeHm)}`
      };
    }
  }

  if (/\b(?:start|enable|turn\s+on|resume)\s+(?:my\s+)?water\s+reminders?\b/i.test(lower)) {
    const clock = extractClockTime(text);
    if (clock && clock.ambiguous) {
      return {
        intentType: 'NEEDS_CLARIFICATION',
        clarificationType: 'AMBIGUOUS_AM_PM',
        reply: `Do you mean ${clock.hour} AM or ${clock.hour} PM?`,
        partialContext: { rawMessage: text }
      };
    }
    const patch = { waterReminderEnabled: true };
    if (clock && !clock.ambiguous) {
      patch.waterStartHour = clock.hour;
    }
    return {
      intentType: 'CONFIGURE_HYDRATION',
      hydrationPatch: patch,
      summaryText: clock && !clock.ambiguous
        ? `Start water reminders at ${formatHumanTime(clock.timeHm)}`
        : 'Enable water reminders'
    };
  }

  // Note: ignore "what is my water goal" / logging etc.
  if (/\b(?:every\s*day|everyday|daily)\b/i.test(lower)) {
    return null;
  }

  return null;
}

function detectManagementIntent(text, { todayParts, nowMs, tz }) {
  const lower = text.toLowerCase().trim();

  // LIST_REMINDERS
  if (
    /^(?:show|list|view|get|check|what\s+are|do\s+i\s+have)\b.*\breminders?\b/i.test(lower)
    || /^(?:my\s+reminders|upcoming\s+reminders|today'?s\s+reminders)\??$/i.test(lower)
  ) {
    const dateFilter = /\btoday\b/i.test(lower)
      ? todayParts.dateStr
      : (/\btomorrow\b/i.test(lower) ? addDaysDateStr(todayParts.dateStr, 1) : null);
    return {
      intentType: 'LIST_REMINDERS',
      dateFilter
    };
  }

  // SNOOZE_REMINDER
  if (/\bsnooze\b/i.test(lower)) {
    let snoozeMinutes = 10;
    const minMatch = text.match(/\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/i);
    const hrMatch = text.match(/\b(\d+)\s*(?:h|hr|hrs|hour|hours)\b/i);
    if (minMatch) snoozeMinutes = Number.parseInt(minMatch[1], 10);
    else if (hrMatch) snoozeMinutes = Number.parseInt(hrMatch[1], 10) * 60;

    if (snoozeMinutes < 1 || snoozeMinutes > 180) {
      return {
        intentType: 'REJECTED',
        reason: 'INVALID_SNOOZE',
        reply: 'Snooze duration must be between 1 and 180 minutes.'
      };
    }

    let query = text
      .replace(/\bsnooze\b/gi, ' ')
      .replace(/\b(?:my|the|current|active|this|for|by)\b/gi, ' ')
      .replace(/\b\d+\s*(?:m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/gi, ' ')
      .replace(/\breminders?\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      intentType: 'SNOOZE_REMINDER',
      snoozeMinutes,
      query: query || null
    };
  }

  // CANCEL_REMINDER / DELETE_REMINDER
  if (/^(?:please\s+)?(?:cancel|delete|remove|clear)\b.*\breminders?\b/i.test(lower)) {
    const clock = extractClockTime(text);
    const dateInfo = extractExplicitDate(text, todayParts);
    let query = text
      .replace(/^(?:please\s+)?(?:cancel|delete|remove|clear)\b/gi, ' ')
      .replace(/\b(?:my|the|this|that|about|for|at|on|scheduled)\b/gi, ' ')
      .replace(/\breminders?\b/gi, ' ');
    if (clock && clock.raw) query = query.replace(clock.raw, ' ');
    if (dateInfo && dateInfo.raw) query = query.replace(dateInfo.raw, ' ');
    query = query.replace(/\s+/g, ' ').trim();

    return {
      intentType: 'CANCEL_REMINDER',
      query: query || null,
      matchTime: clock && !clock.ambiguous ? clock.timeHm : null,
      matchDate: dateInfo && dateInfo.dateStr ? dateInfo.dateStr : null
    };
  }

  // UPDATE_REMINDER: "Move my team meeting reminder to 4 PM", "Change my dentist reminder to tomorrow at 11 AM"
  const updateMatch = text.match(
    /^(?:please\s+)?(?:move|reschedule|change|update|edit)\s+(?:my\s+|the\s+)?(.+?)\s+reminder\s+to\s+(.+)$/i
  );
  if (updateMatch) {
    const targetQuery = sanitizeText(updateMatch[1], 100);
    const newExpr = sanitizeText(updateMatch[2], 140);

    // Check if changing title explicitly
    const titleRename = newExpr.match(/^(?:title\s+)?["'](.+)["']$/i);
    const rel = extractRelativeOffsetMs(newExpr);
    const clock = extractClockTime(newExpr);
    const dateInfo = extractExplicitDate(newExpr, todayParts);

    if (dateInfo && dateInfo.invalidDate) {
      return {
        intentType: 'REJECTED',
        reason: 'INVALID_DATE',
        reply: `${dateInfo.invalidDate} is not a valid calendar date.`
      };
    }

    if (clock && clock.ambiguous) {
      return {
        intentType: 'NEEDS_CLARIFICATION',
        clarificationType: 'AMBIGUOUS_AM_PM',
        reply: `Do you mean ${clock.hour}${clock.minute ? `:${String(clock.minute).padStart(2, '0')}` : ''} AM or ${clock.hour}${clock.minute ? `:${String(clock.minute).padStart(2, '0')}` : ''} PM?`
      };
    }

    let nextStartDate = dateInfo && dateInfo.dateStr ? dateInfo.dateStr : null;
    let nextStartTime = clock && !clock.ambiguous ? clock.timeHm : null;
    if (rel && !rel.invalidTooFar) {
      const targetParts = getZonedParts(new Date(nowMs + rel.offsetMs), tz);
      nextStartDate = targetParts.dateStr;
      nextStartTime = targetParts.timeStr;
    }

    const patch = {};
    if (nextStartDate) patch.startDate = nextStartDate;
    if (nextStartTime) patch.startTime = nextStartTime;
    if (titleRename) patch.title = normalizeTitle(titleRename[1]);

    if (Object.keys(patch).length === 0 && newExpr) {
      patch.title = normalizeTitle(newExpr);
    }

    return {
      intentType: 'UPDATE_REMINDER',
      query: targetQuery,
      patch
    };
  }

  return null;
}

function validateAndNormalizeReminderDraft(draft, { deviceId, nowMs, timezone = DEFAULT_TIMEZONE }) {
  const todayParts = getZonedParts(new Date(nowMs), timezone);
  const type = ALLOWED_AI_REMINDER_TYPES.has(draft.type) ? draft.type : 'ONE_TIME';
  const startDate = draft.startDate;
  const startTime = draft.startTime;

  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'MISSING_DATE',
      reply: 'What date should I schedule that reminder for?'
    };
  }

  const [y, m, d] = startDate.split('-').map((n) => Number.parseInt(n, 10));
  if (!isValidCalendarDate(y, m, d)) {
    return {
      intentType: 'REJECTED',
      reason: 'INVALID_DATE',
      reply: `${startDate} is not a valid calendar date. Please choose a real date.`
    };
  }

  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) {
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'MISSING_TIME',
      reply: `What time on ${formatHumanDate(startDate, todayParts.dateStr)} should I remind you?`
    };
  }

  const [hh, mm] = startTime.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return {
      intentType: 'REJECTED',
      reason: 'INVALID_TIME',
      reply: 'That time does not look valid. Please specify a valid time like 5:00 PM.'
    };
  }

  if (type === 'ONE_TIME') {
    const targetEpochMs = zonedDateTimeToEpochMs(startDate, startTime, timezone);
    if (targetEpochMs === null || targetEpochMs <= nowMs) {
      return {
        intentType: 'REJECTED',
        reason: 'PAST_TIME',
        reply: `${formatHumanTime(startTime)} on ${formatHumanDate(startDate, todayParts.dateStr)} has already passed. Please choose a future time.`
      };
    }
  }

  const title = normalizeTitle(draft.title || (draft.isAlarm ? 'Alarm' : 'Reminder'));
  const message = sanitizeText(draft.message || title, 220) || title;
  const isAlarm = Boolean(draft.isAlarm || draft.reminderCategory === 'ALARM');
  let inferredCategory = 'CUSTOM';
  if (isAlarm) inferredCategory = 'ALARM';
  else if (type === 'YEARLY_BIRTHDAY' || /\bbirthday\b/i.test(title)) inferredCategory = 'BIRTHDAY';
  else if (/\b(?:wedding|anniversary)\b/i.test(title)) inferredCategory = 'WEDDING';
  else if (/\b(?:festival|diwali|pongal|christmas|eid|holi|navratri|onam)\b/i.test(title)) inferredCategory = 'FESTIVAL';
  else if (/\bwater\b/i.test(title)) inferredCategory = 'WATER';

  const reminderCategory = ALLOWED_CATEGORIES.has(draft.reminderCategory)
    ? draft.reminderCategory
    : inferredCategory;
  const animationPreset = draft.animationPreset || resolveDefaultAnimationPreset({
    category: reminderCategory,
    isAlarm: isAlarm || reminderCategory === 'ALARM'
  });

  let repeatDaysOfWeek = Array.isArray(draft.repeatDaysOfWeek)
    ? [...new Set(draft.repeatDaysOfWeek.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))]
    : [];

  if (type === 'WEEKLY' && repeatDaysOfWeek.length === 0) {
    const [sy, sm, sd] = startDate.split('-').map((n) => Number.parseInt(n, 10));
    repeatDaysOfWeek = [new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay()];
  }

  const repeatIntervalHours = type === 'HOURLY'
    ? Math.max(1, Math.min(24, Number.isInteger(draft.repeatIntervalHours) ? draft.repeatIntervalHours : 1))
    : 1;

  const dedupeKey = buildDedupeKey({
    deviceId,
    title,
    type,
    startDate,
    startTime,
    repeatIntervalHours,
    repeatDaysOfWeek
  });

  return {
    intentType: type === 'ONE_TIME' ? 'CREATE_REMINDER' : 'CREATE_RECURRING_REMINDER',
    reminderData: {
      title,
      message,
      type,
      startDate,
      startTime,
      repeatIntervalHours,
      repeatDaysOfWeek,
      timezone,
      priority: Number.isInteger(draft.priority) ? Math.max(1, Math.min(10, draft.priority)) : (isAlarm ? 4 : 2),
      persistentUntilTouch: typeof draft.persistentUntilTouch === 'boolean' ? draft.persistentUntilTouch : true,
      reminderCategory,
      isAlarm: isAlarm || reminderCategory === 'ALARM',
      animationPreset,
      dedupeKey
    }
  };
}

function parseNaturalLanguageReminder(rawMessage, { deviceId = 'CHITTI_001', nowMs = Date.now(), timezone = DEFAULT_TIMEZONE } = {}) {
  const text = sanitizeText(rawMessage, 300);
  if (!text) return null;

  const todayParts = getZonedParts(new Date(nowMs), timezone);

  // Ignore meta questions about how reminders work
  if (/^(?:how|what\s+is|explain|can\s+you)\b.*\breminders?\b\??$/i.test(text)
    && !/\b(?:what\s+are\s+my|list|show)\b/i.test(text)) {
    return null;
  }

  // 1. Management intents (List, Snooze, Cancel, Update)
  const mgmt = detectManagementIntent(text, { todayParts, nowMs, tz: timezone });
  if (mgmt) return mgmt;

  // 2. Hydration config intents ("drink water every hour", "set water goal to 10 glasses", etc.)
  const hydration = detectHydrationConfigIntent(text, { tz: timezone, nowMs });
  if (hydration) return hydration;

  // 3. Reminder or Alarm creation triggers
  const isAlarmTrigger = /\b(?:alarm|wake\s+me\s+up)\b/i.test(text);
  const hasReminderTrigger = isAlarmTrigger || /\b(?:remind\s+me|reminder|birthday)\b/i.test(text);
  if (!hasReminderTrigger) {
    return null;
  }

  // Detect Birthday / Yearly / Wedding / Festival
  const isBirthday = /\bbirthday\b/i.test(text);
  const isWedding = /\b(?:wedding|anniversary)\b/i.test(text);
  const isFestival = /\b(?:festival|diwali|pongal|christmas|eid|holi|navratri|onam)\b/i.test(text);
  const isYearly = /\b(?:every\s+year|yearly|annually)\b/i.test(text) || isBirthday;
  const isMonthly = /\b(?:every\s+month|monthly)\b/i.test(text);
  const isWeekdayRecurrence = /\bevery\s+weekday\b/i.test(text);
  const isEveryDay = /\b(?:every\s*day|everyday|daily)\b/i.test(text);
  const isWeekly = /\bevery\s+week\b/i.test(text)
    || new RegExp(`\\bevery\\s+(?:${Object.keys(WEEKDAY_MAP).join('|')})\\b`, 'i').test(text);

  // Relative offset: "in 10 minutes", "after 30 minutes", "in 2 hours"
  const rel = extractRelativeOffsetMs(text);
  if (rel && rel.invalidTooFar) {
    return {
      intentType: 'REJECTED',
      reason: 'INVALID_OFFSET',
      reply: 'That relative time offset is too far in the future.'
    };
  }
  if (rel) {
    const targetParts = getZonedParts(new Date(nowMs + rel.offsetMs), timezone);
    const title = extractReminderTitle(text, [rel.raw]);
    return validateAndNormalizeReminderDraft(
      {
        title,
        message: title,
        type: 'ONE_TIME',
        startDate: targetParts.dateStr,
        startTime: targetParts.timeStr,
        isAlarm: isAlarmTrigger,
        reminderCategory: isAlarmTrigger ? 'ALARM' : (isBirthday ? 'BIRTHDAY' : (isWedding ? 'WEDDING' : (isFestival ? 'FESTIVAL' : 'CUSTOM')))
      },
      { deviceId, nowMs, timezone }
    );
  }

  // Extract clock & date
  const clock = extractClockTime(text);
  const dateInfo = extractExplicitDate(text, todayParts);
  const monthlyDay = isMonthly ? extractMonthlyDay(text) : null;

  if (dateInfo && dateInfo.invalidDate) {
    return {
      intentType: 'REJECTED',
      reason: 'INVALID_DATE',
      reply: `${dateInfo.invalidDate} is not a valid calendar date. Please provide a valid date.`
    };
  }
  if (monthlyDay && monthlyDay.invalidDay) {
    return {
      intentType: 'REJECTED',
      reason: 'INVALID_DATE',
      reply: `Day ${monthlyDay.invalidDay} is not a valid day of the month.`
    };
  }

  if (clock && clock.ambiguous) {
    const timeLabel = clock.minute > 0 ? `${clock.hour}:${String(clock.minute).padStart(2, '0')}` : `${clock.hour}`;
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'AMBIGUOUS_AM_PM',
      reply: `Do you mean ${timeLabel} AM or ${timeLabel} PM?`,
      partialContext: {
        rawMessage: text,
        hour: clock.hour,
        minute: clock.minute,
        dateStr: dateInfo?.dateStr || (isEveryDay ? todayParts.dateStr : null),
        isBirthday,
        isYearly,
        isMonthly,
        isWeekdayRecurrence,
        isEveryDay,
        isWeekly
      }
    };
  }

  // Determine recurrence type
  let type = 'ONE_TIME';
  let repeatDaysOfWeek = [];
  if (isYearly) type = 'YEARLY_BIRTHDAY';
  else if (isMonthly) type = 'MONTHLY';
  else if (isWeekdayRecurrence) {
    type = 'WEEKLY';
    repeatDaysOfWeek = [1, 2, 3, 4, 5];
  } else if (isWeekly) {
    type = 'WEEKLY';
    if (dateInfo && Number.isInteger(dateInfo.weekday)) {
      repeatDaysOfWeek = [dateInfo.weekday];
    }
  } else if (isEveryDay) {
    type = 'DAILY';
  }

  // Determine startDate
  let startDate = dateInfo?.dateStr || null;
  if (!startDate && type === 'DAILY') {
    startDate = todayParts.dateStr;
    if (clock && !clock.ambiguous) {
      const candidateEpoch = zonedDateTimeToEpochMs(startDate, clock.timeHm, timezone);
      if (candidateEpoch !== null && candidateEpoch <= nowMs) {
        startDate = addDaysDateStr(todayParts.dateStr, 1);
      }
    }
  } else if (!startDate && type === 'WEEKLY') {
    if (isWeekdayRecurrence) {
      // Find next weekday >= today (or tomorrow if today's time passed)
      let cursor = todayParts.dateStr;
      for (let i = 0; i < 8; i++) {
        const [cy, cm, cd] = cursor.split('-').map((n) => Number.parseInt(n, 10));
        const dow = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
        if (dow >= 1 && dow <= 5) {
          if (clock && !clock.ambiguous && i === 0) {
            const ep = zonedDateTimeToEpochMs(cursor, clock.timeHm, timezone);
            if (ep !== null && ep <= nowMs) {
              cursor = addDaysDateStr(cursor, 1);
              continue;
            }
          }
          startDate = cursor;
          break;
        }
        cursor = addDaysDateStr(cursor, 1);
      }
    } else {
      startDate = todayParts.dateStr;
    }
  } else if (!startDate && type === 'MONTHLY') {
    const targetDay = monthlyDay ? monthlyDay.day : todayParts.day;
    let y = todayParts.year;
    let m = todayParts.month;
    const clampedDay = Math.min(targetDay, getDaysInMonth(y, m));
    let candidate = formatDateYmd(y, m, clampedDay);
    const candidateTime = clock && !clock.ambiguous ? clock.timeHm : '09:00';
    const ep = zonedDateTimeToEpochMs(candidate, candidateTime, timezone);
    if (candidate < todayParts.dateStr || (ep !== null && ep <= nowMs)) {
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      candidate = formatDateYmd(y, m, Math.min(targetDay, getDaysInMonth(y, m)));
    }
    startDate = candidate;
  }

  // Handle weekly "Every Monday at 9 AM" if today IS Monday and 9 AM already passed -> shift +7 days
  if (type === 'WEEKLY' && dateInfo && Number.isInteger(dateInfo.weekday) && clock && !clock.ambiguous) {
    const ep = zonedDateTimeToEpochMs(startDate, clock.timeHm, timezone);
    if (ep !== null && ep <= nowMs) {
      startDate = addDaysDateStr(startDate, 7);
    }
  }

  // Determine startTime
  let startTime = clock && !clock.ambiguous ? clock.timeHm : null;
  if (type === 'YEARLY_BIRTHDAY' && startDate && !startTime) {
    startTime = '09:00';
  }

  // Missing date and/or time clarification
  if (!startDate && !startTime) {
    const forDur = extractForDurationHint(text);
    if (forDur) {
      return {
        intentType: 'NEEDS_CLARIFICATION',
        clarificationType: 'DURATION_NEEDS_START_OR_END',
        reply: `Do you want me to remind you when ${forDur.label} is up (in ${forDur.label}), or at a specific start time (for example, "today at 6 PM")?`,
        partialContext: { rawMessage: text, forDurationMinutes: forDur.minutes, forDurationRaw: forDur.raw }
      };
    }
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'MISSING_DATE_AND_TIME',
      reply: 'When should I remind you? Please share a date and time (for example, "today at 5 PM" or "tomorrow at 10 AM").',
      partialContext: { rawMessage: text }
    };
  }

  if (!startDate && startTime) {
    // Only time given? E.g., "Remind me at 6 PM to stretch" -> ambiguous/assume today? Safer to ask OR only assume when "today" was said.
    // Wait: if someone says "Remind me to take medicine at 8 PM" without date -> ask if today or every day, or clarify date!
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'MISSING_DATE',
      reply: `Should I schedule that for today at ${formatHumanTime(startTime)}, tomorrow, or every day?`,
      partialContext: { rawMessage: text, startTime }
    };
  }

  if (startDate && !startTime) {
    return {
      intentType: 'NEEDS_CLARIFICATION',
      clarificationType: 'MISSING_TIME',
      reply: `What time on ${formatHumanDate(startDate, todayParts.dateStr)} should I remind you?`,
      partialContext: { rawMessage: text, startDate }
    };
  }

  const phrases = [clock?.raw, dateInfo?.raw, monthlyDay?.raw].filter(Boolean);
  let title = extractReminderTitle(text, phrases);
  if (isBirthday && !/\bbirthday\b/i.test(title)) {
    title = `${title} Birthday`.trim();
  }

  let cat = 'CUSTOM';
  if (isAlarmTrigger) cat = 'ALARM';
  else if (isBirthday) cat = 'BIRTHDAY';
  else if (isWedding) cat = 'WEDDING';
  else if (isFestival) cat = 'FESTIVAL';
  else if (/\bwater\b/i.test(title)) cat = 'WATER';

  return validateAndNormalizeReminderDraft(
    {
      title,
      message: title,
      type,
      startDate,
      startTime,
      repeatDaysOfWeek,
      isAlarm: isAlarmTrigger,
      reminderCategory: cat
    },
    { deviceId, nowMs, timezone }
  );
}

/**
 * Resolves a follow-up clarification reply (e.g., "5 PM", "PM", "tomorrow at 10 AM")
 * against a saved partial clarification context.
 */
function resolveClarificationFollowUp(rawReply, partialContext, opts = {}) {
  if (!partialContext || !partialContext.rawMessage) return null;
  const replyClean = sanitizeText(rawReply, 100);
  if (!replyClean) return null;

  // Standalone AM / PM answer to ambiguous hour
  const ampmOnly = replyClean.match(/^(?:in\s+the\s+)?(am|pm|a\.m\.|p\.m\.|morning|evening|night)$/i);
  if (ampmOnly && Number.isInteger(partialContext.hour)) {
    const token = /^(?:pm|p\.m\.|evening|night)/i.test(ampmOnly[1]) ? 'PM' : 'AM';
    const minStr = partialContext.minute > 0 ? `:${String(partialContext.minute).padStart(2, '0')}` : '';
    const updatedMessage = partialContext.rawMessage.replace(
      /\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\b/i,
      `at ${partialContext.hour}${minStr} ${token}`
    );
    return parseNaturalLanguageReminder(updatedMessage, opts);
  }

  // If clarification asked about "for <duration>" and user confirms end-of-duration ("when it's up", "in 1 hour", "now")
  if (partialContext.forDurationMinutes && /^(?:when\s+it(?:'s|\s+is)\s+up|after\b|in\b|from\s+now|now\b|finish\b|end\b)/i.test(replyClean)) {
    const mins = partialContext.forDurationMinutes;
    const baseText = partialContext.forDurationRaw
      ? partialContext.rawMessage.replace(partialContext.forDurationRaw, `in ${mins} minutes`)
      : `${partialContext.rawMessage} in ${mins} minutes`;
    return parseNaturalLanguageReminder(baseText, opts);
  }

  // User repeated hour with AM/PM like "5 PM" or provided date/time like "today at 5 PM"
  const relFollowUpRe = new RegExp(`^(?:today|tomorrow|every\\s+day|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)|(?:in|after)\\s+${QTY_PATTERN}\\s*(?:min|mins|minute|minutes|h|hr|hrs|hour|hours))`, 'i');
  if (relFollowUpRe.test(replyClean)) {
    const combined = `${partialContext.rawMessage} ${replyClean}`;
    return parseNaturalLanguageReminder(combined, opts);
  }

  return null;
}

/**
 * Strictly validates and normalizes a Gemini-suggested reminderIntent object.
 * Never trusts Gemini fields blindly — enforces Asia/Kolkata dates, valid intervals,
 * and strips unauthorized fields like deviceId or waterCount.
 */
function validateGeminiReminderIntent(geminiIntent, { deviceId = 'CHITTI_001', nowMs = Date.now(), timezone = DEFAULT_TIMEZONE } = {}) {
  if (!geminiIntent || typeof geminiIntent !== 'object') return null;

  const intentType = String(geminiIntent.intentType || 'NONE').toUpperCase().trim();
  if (intentType === 'NONE' || intentType === '') return null;

  if (intentType === 'LIST_REMINDERS') {
    const dateFilter = typeof geminiIntent.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(geminiIntent.startDate)
      ? geminiIntent.startDate
      : null;
    return { intentType: 'LIST_REMINDERS', dateFilter };
  }

  if (intentType === 'CANCEL_REMINDER') {
    return {
      intentType: 'CANCEL_REMINDER',
      query: sanitizeText(geminiIntent.targetQuery || geminiIntent.title || '', 100) || null,
      matchTime: typeof geminiIntent.startTime === 'string' && /^\d{2}:\d{2}$/.test(geminiIntent.startTime)
        ? geminiIntent.startTime
        : null,
      matchDate: typeof geminiIntent.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(geminiIntent.startDate)
        ? geminiIntent.startDate
        : null
    };
  }

  if (intentType === 'SNOOZE_REMINDER') {
    const mins = Number.parseInt(geminiIntent.snoozeMinutes, 10);
    if (!Number.isInteger(mins) || mins < 1 || mins > 180) {
      return {
        intentType: 'REJECTED',
        reason: 'INVALID_SNOOZE',
        reply: 'Snooze duration must be between 1 and 180 minutes.'
      };
    }
    return {
      intentType: 'SNOOZE_REMINDER',
      snoozeMinutes: mins,
      query: sanitizeText(geminiIntent.targetQuery || geminiIntent.title || '', 100) || null
    };
  }

  if (intentType === 'UPDATE_REMINDER') {
    const patch = {};
    if (typeof geminiIntent.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(geminiIntent.startDate)) {
      const [y, m, d] = geminiIntent.startDate.split('-').map((n) => Number.parseInt(n, 10));
      if (!isValidCalendarDate(y, m, d)) {
        return { intentType: 'REJECTED', reason: 'INVALID_DATE', reply: 'That date is not a valid calendar date.' };
      }
      patch.startDate = geminiIntent.startDate;
    }
    if (typeof geminiIntent.startTime === 'string' && /^\d{2}:\d{2}$/.test(geminiIntent.startTime)) {
      patch.startTime = geminiIntent.startTime;
    }
    if (typeof geminiIntent.title === 'string' && geminiIntent.title.trim()) {
      patch.title = normalizeTitle(geminiIntent.title);
    }
    return {
      intentType: 'UPDATE_REMINDER',
      query: sanitizeText(geminiIntent.targetQuery || '', 100) || null,
      patch
    };
  }

  if (intentType === 'CONFIGURE_HYDRATION') {
    const patch = {};
    if (geminiIntent.waterGoal !== undefined && geminiIntent.waterGoal !== null) {
      const g = Number.parseInt(geminiIntent.waterGoal, 10);
      if (!Number.isInteger(g) || g < 1 || g > 30) {
        return { intentType: 'REJECTED', reason: 'INVALID_HYDRATION_GOAL', reply: 'Daily water goal must be between 1 and 30 glasses.' };
      }
      patch.waterGoal = g;
    }
    if (geminiIntent.waterIntervalMinutes !== undefined && geminiIntent.waterIntervalMinutes !== null) {
      const mins = Number.parseInt(geminiIntent.waterIntervalMinutes, 10);
      if (!Number.isInteger(mins) || mins < 15 || mins > 360) {
        return { intentType: 'REJECTED', reason: 'INVALID_HYDRATION_INTERVAL', reply: 'Water reminder interval must be between 15 and 360 minutes.' };
      }
      patch.waterIntervalMinutes = mins;
    }
    if (geminiIntent.waterStartHour !== undefined && geminiIntent.waterStartHour !== null) {
      const sh = Number.parseInt(geminiIntent.waterStartHour, 10);
      if (!Number.isInteger(sh) || sh < 0 || sh > 23) {
        return { intentType: 'REJECTED', reason: 'INVALID_HYDRATION_HOURS', reply: 'Water start hour must be between 0 and 23.' };
      }
      patch.waterStartHour = sh;
    }
    if (geminiIntent.waterEndHour !== undefined && geminiIntent.waterEndHour !== null) {
      const eh = Number.parseInt(geminiIntent.waterEndHour, 10);
      if (!Number.isInteger(eh) || eh < 0 || eh > 23) {
        return { intentType: 'REJECTED', reason: 'INVALID_HYDRATION_HOURS', reply: 'Water end hour must be between 0 and 23.' };
      }
      patch.waterEndHour = eh;
    }
    if (typeof geminiIntent.waterReminderEnabled === 'boolean') {
      patch.waterReminderEnabled = geminiIntent.waterReminderEnabled;
    }
    if (Object.keys(patch).length === 0) return null;
    if (patch.waterStartHour !== undefined && patch.waterEndHour !== undefined && patch.waterStartHour >= patch.waterEndHour) {
      return { intentType: 'REJECTED', reason: 'INVALID_HYDRATION_HOURS', reply: 'Water reminder start hour must be earlier than end hour.' };
    }
    return {
      intentType: 'CONFIGURE_HYDRATION',
      hydrationPatch: patch,
      summaryText: 'Update hydration settings'
    };
  }

  if (intentType === 'CREATE_REMINDER' || intentType === 'CREATE_RECURRING_REMINDER') {
    const rawType = String(geminiIntent.type || 'ONE_TIME').toUpperCase().trim();
    if (!ALLOWED_AI_REMINDER_TYPES.has(rawType)) {
      return {
        intentType: 'REJECTED',
        reason: 'UNSUPPORTED_RECURRENCE',
        reply: `Unsupported reminder recurrence type: ${rawType}`
      };
    }
    return validateAndNormalizeReminderDraft(
      {
        title: geminiIntent.title || 'Reminder',
        message: geminiIntent.message || geminiIntent.title || 'Reminder',
        type: rawType,
        startDate: geminiIntent.startDate,
        startTime: geminiIntent.startTime,
        repeatDaysOfWeek: geminiIntent.repeatDaysOfWeek,
        repeatIntervalHours: geminiIntent.repeatIntervalHours,
        reminderCategory: geminiIntent.reminderCategory
      },
      { deviceId, nowMs, timezone }
    );
  }

  return null;
}

function formatProposalReply(intent, { todayDateStr } = {}) {
  if (intent.intentType === 'CONFIGURE_HYDRATION') {
    const p = intent.hydrationPatch || {};
    const parts = [];
    if (p.waterReminderEnabled === false) parts.push('turn off water reminders');
    else if (p.waterReminderEnabled === true) parts.push('enable water reminders');
    if (p.waterIntervalMinutes !== undefined) parts.push(`every ${p.waterIntervalMinutes} minutes`);
    if (p.waterGoal !== undefined) parts.push(`daily goal of ${p.waterGoal} glasses`);
    if (p.waterStartHour !== undefined) parts.push(`starting at ${formatHumanTime(formatTimeHm(p.waterStartHour, 0))}`);
    if (p.waterEndHour !== undefined) parts.push(`until ${formatHumanTime(formatTimeHm(p.waterEndHour, 0))}`);
    const desc = parts.join(', ') || intent.summaryText || 'update hydration settings';
    return `Should I ${desc}? Reply "Yes" to confirm or "Cancel" to discard.`;
  }

  const r = intent.reminderData;
  const dateLabel = formatHumanDate(r.startDate, todayDateStr);
  const timeLabel = formatHumanTime(r.startTime);
  let freqLabel = `on ${dateLabel}`;
  if (r.type === 'DAILY') freqLabel = `every day starting ${dateLabel}`;
  else if (r.type === 'WEEKLY') {
    const dayNames = (r.repeatDaysOfWeek || []).map((d) => WEEKDAY_NAMES[d]).filter(Boolean);
    freqLabel = dayNames.length === 5 && dayNames.join(',') === 'Monday,Tuesday,Wednesday,Thursday,Friday'
      ? `every weekday starting ${dateLabel}`
      : `every ${dayNames.join(', ') || 'week'} starting ${dateLabel}`;
  } else if (r.type === 'MONTHLY') freqLabel = `every month starting ${dateLabel}`;
  else if (r.type === 'YEARLY_BIRTHDAY') freqLabel = `every year starting ${dateLabel}`;

  const kindLabel = r.isAlarm || r.reminderCategory === 'ALARM' ? 'an alarm' : 'a reminder';
  return `I prepared ${kindLabel}: "${r.title}" at ${timeLabel} (${freqLabel}). Reply "Yes" to confirm, "Cancel" to discard, or tell me to change the time or title.`;
}

module.exports = {
  DEFAULT_TIMEZONE,
  ALLOWED_AI_REMINDER_TYPES,
  sanitizeText,
  addDaysDateStr,
  isValidCalendarDate,
  formatHumanTime,
  formatHumanDate,
  buildDedupeKey,
  parseConfirmationTurn,
  parseNaturalLanguageReminder,
  resolveClarificationFollowUp,
  validateGeminiReminderIntent,
  formatProposalReply
};
