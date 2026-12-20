export const DEFAULT_DEVICE_ID = import.meta.env.VITE_DEFAULT_DEVICE_ID || 'CHITTI_001';

export const EMOTIONS = [
  { id: 'NEUTRAL', label: 'Neutral', tagline: 'Calm & attentive', accent: '#8b9dff', defaultDuration: 3000 },
  { id: 'HAPPY', label: 'Happy', tagline: 'Warm smile & giggle', accent: '#7dd3fc', defaultDuration: 3500 },
  { id: 'SAD', label: 'Sad', tagline: 'Droopy eyes & tears', accent: '#60a5fa', defaultDuration: 3500 },
  { id: 'ANGRY', label: 'Angry', tagline: 'Sloped brow & steam', accent: '#f87171', defaultDuration: 3500 },
  { id: 'SLEEPY', label: 'Sleepy', tagline: 'Heavy lids & Zzz', accent: '#94a3b8', defaultDuration: 4000 },
  { id: 'SURPRISED', label: 'Surprised', tagline: 'Wide eyes & dilated pupil', accent: '#fbbf24', defaultDuration: 2500 },
  { id: 'CURIOUS', label: 'Curious', tagline: 'Asymmetric tilted gaze', accent: '#a5b4fc', defaultDuration: 3000 },
  { id: 'CONFUSED', label: 'Confused', tagline: 'Quizzical brow & ?', accent: '#c084fc', defaultDuration: 3000 },
  { id: 'EXCITED', label: 'Excited', tagline: 'Bouncing starry eyes', accent: '#38bdf8', defaultDuration: 3500 },
  { id: 'LOVE', label: 'Love', tagline: 'Pulsing heart eyes', accent: '#f472b6', defaultDuration: 4000 },
  { id: 'DIZZY', label: 'Dizzy', tagline: 'Orbiting pupils & wobble', accent: '#34d399', defaultDuration: 3500 }
];

export const FIRMWARE_PAGES = [
  { id: 'FACE', label: 'Robot Face', description: 'Animated CHITTI eyes', durationMs: 0 },
  { id: 'CLOCK', label: 'Clock', description: 'NTP time & weekday', durationMs: 8000 },
  { id: 'WEATHER', label: 'Weather', description: 'Open-Meteo live temp', durationMs: 8000 },
  { id: 'TODAY', label: 'Today / Occasion', description: 'Date & special occasion', durationMs: 5000 },
  { id: 'WATER', label: 'Water Animation', description: 'Drinking bottle animation', durationMs: 5600 },
  { id: 'WATERLOG', label: 'Water Tracker', description: 'Daily glasses progress', durationMs: 4000 },
  { id: 'CUSTOM_TEXT', label: 'Custom Text', description: 'Multi-line OLED message', durationMs: 6000 }
];

export const ANIMATION_CONTROLS = [
  {
    id: 'idle',
    label: 'Idle Neutral',
    description: 'Calm breathing & autonomous blinking',
    commandType: 'EMOTION',
    payload: { emotion: 'NEUTRAL', durationMs: 3000, priority: 2 },
    badge: 'Supported'
  },
  {
    id: 'happy',
    label: 'Happy Giggle',
    description: 'Smiling crescent eyes with sparkle particles',
    commandType: 'EMOTION',
    payload: { emotion: 'HAPPY', durationMs: 3500, priority: 2 },
    badge: 'Supported'
  },
  {
    id: 'curious',
    label: 'Curious Tilt',
    description: 'Asymmetric inquisitive eye sizing + ? particle',
    commandType: 'EMOTION',
    payload: { emotion: 'CURIOUS', durationMs: 3000, priority: 2 },
    badge: 'Supported'
  },
  {
    id: 'surprise',
    label: 'Surprise Jolt',
    description: 'Wide eyes with dilated pupils & ! particle',
    commandType: 'EMOTION',
    payload: { emotion: 'SURPRISED', durationMs: 2200, priority: 3 },
    badge: 'Supported'
  },
  {
    id: 'love',
    label: 'Love Hearts',
    description: 'Heart-eye transition + floating hearts',
    commandType: 'EMOTION',
    payload: { emotion: 'LOVE', durationMs: 4000, priority: 2 },
    badge: 'Supported'
  },
  {
    id: 'excited',
    label: 'Excited Bounce',
    description: 'Bouncing smiling eyes + falling stars',
    commandType: 'EMOTION',
    payload: { emotion: 'EXCITED', durationMs: 3500, priority: 2 },
    badge: 'Supported'
  },
  {
    id: 'dizzy',
    label: 'Dizzy Orbit',
    description: 'Orbiting pupils & eye wobble',
    commandType: 'EMOTION',
    payload: { emotion: 'DIZZY', durationMs: 3500, priority: 3 },
    badge: 'Supported'
  },
  {
    id: 'sleep',
    label: 'Sleep Animation',
    description: 'Close eyelids & enter low-contrast sleep bars',
    commandType: 'SLEEP',
    payload: {},
    badge: 'Supported'
  },
  {
    id: 'wake',
    label: 'Wake Animation',
    description: 'Restore OLED brightness & wake from sleep',
    commandType: 'WAKE',
    payload: {},
    badge: 'Supported'
  },
  {
    id: 'water_drink',
    label: 'Water Drink',
    description: 'Play bottle-drinking OLED sequence',
    commandType: 'PAGE',
    payload: { page: 'WATER', durationMs: 5600, wakeIfSleeping: true },
    badge: 'Supported'
  }
];

export const FIRMWARE_STATIC_OCCASIONS = [
  // Annual fixed occasions from chitti_ai.ino DAYS[]
  { m: 1, d: 1, y: 0, title: 'Happy New Year!' },
  { m: 1, d: 12, y: 0, title: 'National Youth Day' },
  { m: 1, d: 24, y: 0, title: 'Girl Child Day' },
  { m: 1, d: 26, y: 0, title: 'Republic Day' },
  { m: 1, d: 30, y: 0, title: "Martyrs' Day" },
  { m: 2, d: 14, y: 0, title: "Valentine's Day" },
  { m: 2, d: 28, y: 0, title: 'Science Day' },
  { m: 3, d: 8, y: 0, title: "Women's Day" },
  { m: 3, d: 14, y: 0, title: 'Pi Day' },
  { m: 3, d: 22, y: 0, title: 'World Water Day' },
  { m: 4, d: 1, y: 0, title: "April Fools' Day" },
  { m: 4, d: 7, y: 0, title: 'World Health Day' },
  { m: 4, d: 14, y: 0, title: 'Tamil New Year!' },
  { m: 4, d: 22, y: 0, title: 'Earth Day' },
  { m: 5, d: 1, y: 0, title: 'Labour Day' },
  { m: 5, d: 11, y: 0, title: 'Technology Day' },
  { m: 6, d: 5, y: 0, title: 'Environment Day' },
  { m: 6, d: 21, y: 0, title: 'Yoga Day' },
  { m: 7, d: 1, y: 0, title: "Doctors' Day" },
  { m: 8, d: 15, y: 0, title: 'Independence Day' },
  { m: 9, d: 5, y: 0, title: "Teachers' Day" },
  { m: 9, d: 15, y: 0, title: "Engineers' Day" },
  { m: 10, d: 2, y: 0, title: 'Gandhi Jayanti' },
  { m: 10, d: 15, y: 0, title: 'Dr Kalam Birthday' },
  { m: 10, d: 31, y: 0, title: 'Halloween' },
  { m: 11, d: 1, y: 0, title: 'Tamil Nadu Day' },
  { m: 11, d: 14, y: 0, title: "Children's Day" },
  { m: 12, d: 24, y: 0, title: 'Christmas Eve' },
  { m: 12, d: 25, y: 0, title: 'Merry Christmas!' },
  { m: 12, d: 31, y: 0, title: "New Year's Eve" },
  // 2027 lunar festivals from chitti_ai.ino DAYS[]
  { m: 1, d: 14, y: 2027, title: 'Bhogi / Sankranti' },
  { m: 1, d: 15, y: 2027, title: 'Happy Pongal!' },
  { m: 1, d: 16, y: 2027, title: 'Mattu Pongal' },
  { m: 2, d: 11, y: 2027, title: 'Vasant Panchami' },
  { m: 3, d: 6, y: 2027, title: 'Maha Shivaratri' },
  { m: 3, d: 10, y: 2027, title: 'Eid Mubarak!' },
  { m: 3, d: 23, y: 2027, title: 'Happy Holi!' },
  { m: 3, d: 26, y: 2027, title: 'Good Friday' },
  { m: 3, d: 28, y: 2027, title: 'Happy Easter!' },
  { m: 4, d: 7, y: 2027, title: 'Happy Ugadi!' },
  { m: 4, d: 15, y: 2027, title: 'Ram Navami' },
  { m: 4, d: 19, y: 2027, title: 'Mahavir Jayanti' },
  { m: 5, d: 17, y: 2027, title: 'Bakrid Mubarak!' },
  { m: 5, d: 20, y: 2027, title: 'Buddha Purnima' },
  { m: 6, d: 16, y: 2027, title: 'Muharram' },
  { m: 7, d: 5, y: 2027, title: 'Rath Yatra' },
  { m: 8, d: 15, y: 2027, title: 'Milad-un-Nabi' },
  { m: 8, d: 17, y: 2027, title: 'Raksha Bandhan' },
  { m: 8, d: 25, y: 2027, title: 'Janmashtami' },
  { m: 9, d: 4, y: 2027, title: 'Vinayaka Chaturthi' },
  { m: 9, d: 12, y: 2027, title: 'Happy Onam!' },
  { m: 9, d: 30, y: 2027, title: 'Navaratri begins' },
  { m: 10, d: 8, y: 2027, title: 'Ayudha Pooja' },
  { m: 10, d: 9, y: 2027, title: 'Vijayadashami' },
  { m: 10, d: 28, y: 2027, title: 'Happy Deepavali!' },
  { m: 10, d: 29, y: 2027, title: 'Happy Diwali!' },
  { m: 11, d: 14, y: 2027, title: 'Guru Nanak Jayanti' }
];

export function getFirmwareOccasionsForDate(year, month, day) {
  const list = FIRMWARE_STATIC_OCCASIONS
    .filter((o) => o.m === month && o.d === day && (o.y === 0 || o.y === year))
    .map((o) => o.title);

  const dt = new Date(Date.UTC(year, month - 1, day));
  const wday = dt.getUTCDay();
  if (month === 5 && wday === 0 && day >= 8 && day <= 14) list.push("Happy Mother's Day!");
  if (month === 6 && wday === 0 && day >= 15 && day <= 21) list.push("Happy Father's Day!");
  if (month === 8 && wday === 0 && day <= 7) list.push('Friendship Day');
  return list;
}

export const ANIMATION_PRESETS = [
  { id: 'BIRTHDAY_SPARK', label: 'Birthday Spark', category: 'BIRTHDAY', description: 'Twinkling celebration stars & sparkles' },
  { id: 'WEDDING_HEARTS', label: 'Wedding Hearts', category: 'WEDDING', description: 'Interlocking rings & floating hearts' },
  { id: 'FESTIVAL_LANTERN', label: 'Festival Lantern', category: 'FESTIVAL', description: 'Warm glowing diya flame & sparkles' },
  { id: 'OCCASION_STAR', label: 'Occasion Star', category: 'OCCASION', description: 'Special day star halo framing' },
  { id: 'ALARM_PULSE', label: 'Alarm Pulse', category: 'ALARM', description: 'Ringing alarm bells & pulsing frame' },
  { id: 'REMINDER_CARD', label: 'Reminder Card', category: 'CUSTOM', description: 'Clean card frame & chime dot' },
  { id: 'WATER_DROP', label: 'Water Droplet', category: 'WATER', description: 'Drinking bottle & falling droplets' }
];

export const TEXT_ALIGN_OPTIONS = [
  { id: 'LEFT', label: 'Left' },
  { id: 'CENTER', label: 'Center' },
  { id: 'RIGHT', label: 'Right' }
];

export const TEXT_SIZE_OPTIONS = [
  { id: 'SMALL', label: 'Small', maxChars: 24, maxLinesTitle: 5, maxLinesNoTitle: 6 },
  { id: 'MEDIUM', label: 'Medium', maxChars: 20, maxLinesTitle: 4, maxLinesNoTitle: 5 },
  { id: 'LARGE', label: 'Large', maxChars: 16, maxLinesTitle: 3, maxLinesNoTitle: 4 },
  { id: 'XLARGE', label: 'XL / Max', maxChars: 12, maxLinesTitle: 2, maxLinesNoTitle: 3 }
];

export function defaultAnimPresetForCategory(category) {
  switch (String(category || '').toUpperCase()) {
    case 'BIRTHDAY': return 'BIRTHDAY_SPARK';
    case 'WEDDING':
    case 'ANNIVERSARY': return 'WEDDING_HEARTS';
    case 'FESTIVAL': return 'FESTIVAL_LANTERN';
    case 'SPECIAL_OCCASION':
    case 'OCCASION': return 'OCCASION_STAR';
    case 'ALARM': return 'ALARM_PULSE';
    case 'WATER': return 'WATER_DROP';
    default: return 'REMINDER_CARD';
  }
}

export const STORAGE_KEYS = {
  INTRO_ENABLED: 'chitti.ui.introEnabled',
  AUTO_PLAY_INTRO: 'chitti.ui.autoPlayIntro',
  SOUND_ENABLED: 'chitti.ui.soundEnabled',
  AUTO_POLL_ENABLED: 'chitti.ui.autoPollEnabled',
  MOOD_SYNC_ENABLED: 'chitti.ui.moodSyncEnabled',
  DISPLAY_TEXT_ALIGN: 'chitti.ui.displayTextAlign',
  DISPLAY_TEXT_SIZE: 'chitti.ui.displayTextSize',
  DASHBOARD_PREFS_META: 'chitti.ui.dashboardPrefsMeta',
  TEXT_HISTORY: 'chitti.ui.textHistory',
  SESSION_TOKEN: 'chitti.ui.sessionToken'
};
