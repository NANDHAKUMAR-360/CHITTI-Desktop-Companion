const { VALID_EMOTIONS, VALID_PAGES } = require('../utils/validators');

const SUPPORTED_EMOTION_SET = new Set(VALID_EMOTIONS);
const SUPPORTED_CONTEXT_PAGES = new Set(['CLOCK', 'WEATHER', 'TODAY', 'WATERLOG']);

const MOOD_HINT_TO_FIRMWARE = {
  CALM: 'NEUTRAL',
  NEUTRAL: 'NEUTRAL',
  HAPPY: 'HAPPY',
  LAUGH: 'HAPPY',
  LAUGHING: 'HAPPY',
  GIGGLING: 'HAPPY',
  PLAYFUL: 'HAPPY',
  EXCITED: 'EXCITED',
  CARING: 'HAPPY',
  COMFORTING: 'SAD',
  SAD: 'SAD',
  SHY: 'LOVE',
  AFFECTIONATE: 'LOVE',
  LOVE: 'LOVE',
  CURIOUS: 'CURIOUS',
  SURPRISED: 'SURPRISED',
  CONFUSED: 'CONFUSED',
  SLEEP: 'SLEEPY',
  TIRED: 'SLEEPY',
  SLEEPY: 'SLEEPY',
  ANGRY: 'ANGRY',
  DIZZY: 'DIZZY'
};

function normalizeEmotionAlias(rawEmotion) {
  if (typeof rawEmotion !== 'string') return 'NEUTRAL';
  const upper = rawEmotion.trim().toUpperCase();
  if (SUPPORTED_EMOTION_SET.has(upper)) return upper;
  return MOOD_HINT_TO_FIRMWARE[upper] || 'NEUTRAL';
}

function normalizeMoodHint(rawHint, fallbackEmotion = 'NEUTRAL') {
  if (typeof rawHint !== 'string') return fallbackEmotion;
  const key = rawHint.trim().toUpperCase();
  if (MOOD_HINT_TO_FIRMWARE[key]) return key;
  if (SUPPORTED_EMOTION_SET.has(key)) return key;
  return fallbackEmotion;
}

function normalizeRecommendedPage(rawPage) {
  if (typeof rawPage !== 'string') return 'NONE';
  const upper = rawPage.trim().toUpperCase();
  if (SUPPORTED_CONTEXT_PAGES.has(upper) && VALID_PAGES.includes(upper)) {
    return upper;
  }
  return 'NONE';
}

/**
 * Classifies nuanced conversational intent against the 11 verified v4.3.0
 * firmware emotions and prevents redundant command floods via per-device
 * state deduplication and cooldown windows.
 */
function createEmotionEngine({
  sameEmotionCooldownMs = 12000,
  minDispatchGapMs = 1500
} = {}) {
  const lastDispatchedByDevice = new Map();

  function inferContextualAdjustments({ userMessage = '', emotion, moodHint, recommendedPage }) {
    const lower = String(userMessage).toLowerCase();
    let finalEmotion = normalizeEmotionAlias(emotion);
    let finalMoodHint = normalizeMoodHint(moodHint, finalEmotion);
    if (finalEmotion === 'NEUTRAL' && finalMoodHint !== 'NEUTRAL' && MOOD_HINT_TO_FIRMWARE[finalMoodHint]) {
      finalEmotion = MOOD_HINT_TO_FIRMWARE[finalMoodHint];
    }
    let finalPage = normalizeRecommendedPage(recommendedPage);

    const hasNegatedNegative = /\b(not|never|no|don'?t\s+feel)\s+(?:feeling\s+)?(sad|lonely|low|down|stressed|bad|tired)\b/.test(lower);

    // Guard clear conversational intent so isolated or negated keywords never mis-trigger
    if (/\b(i love you|love you chitti|you'?re so cute|miss you)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'CURIOUS') {
        finalEmotion = 'LOVE';
        finalMoodHint = finalMoodHint === 'SHY' ? 'SHY' : 'AFFECTIONATE';
      }
    } else if (/\b(won first|first prize|passed my|got selected|completed my project|good news)\b/.test(lower) && !/\b(wish|no|not)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'HAPPY') {
        finalEmotion = 'EXCITED';
        finalMoodHint = 'EXCITED';
      }
    } else if (!hasNegatedNegative && /\b(i am going to sleep|i'?m going to sleep|good\s*night|so sleepy|exhausted|feel sleepy)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'SAD') {
        finalEmotion = 'SLEEPY';
        finalMoodHint = 'TIRED';
      }
    } else if (!hasNegatedNegative && /\b(feel lonely|feeling low|feeling down|really sad|had a bad day|so stressed)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'EXCITED') {
        finalEmotion = 'SAD';
        finalMoodHint = 'COMFORTING';
      }
    } else if (/\b(ha\s*ha+|lol|lmao|so funny|made me laugh)\b/.test(lower) && finalEmotion === 'NEUTRAL') {
      finalEmotion = 'HAPPY';
      finalMoodHint = 'LAUGH';
    }

    if (finalPage === 'NONE') {
      if (/\b(what time|current time|time now|what'?s the time)\b/.test(lower)) {
        finalPage = 'CLOCK';
      } else if (/\b(how is the weather|what'?s the weather|weather today)\b/.test(lower)) {
        finalPage = 'WEATHER';
      } else if (/\b(what'?s special today|today'?s date|special day|any festival today)\b/.test(lower)) {
        finalPage = 'TODAY';
      } else if (/\b(water count|how many glasses|hydration status|water progress)\b/.test(lower)) {
        finalPage = 'WATERLOG';
      }
    }

    return {
      emotion: finalEmotion,
      moodHint: finalMoodHint,
      recommendedPage: finalPage
    };
  }

  function evaluate({
    deviceId,
    userMessage,
    aiResult,
    device,
    dispatchOptIn = false,
    wakeOverrideActive = false,
    nowMs = Date.now()
  }) {
    const adjusted = inferContextualAdjustments({
      userMessage,
      emotion: aiResult.emotion,
      moodHint: aiResult.moodHint,
      recommendedPage: aiResult.recommendedPage
    });

    const mappedFrom = adjusted.moodHint !== adjusted.emotion ? adjusted.moodHint : null;
    const deviceOnline = Boolean(device?.online);
    const deviceSleeping = Boolean(device?.status?.sleeping) && !wakeOverrideActive;
    const currentDeviceEmotion = device?.status?.emotion || null;
    const wantsEmotionExpress = Boolean(aiResult.shouldExpressEmotion) && adjusted.emotion !== 'NEUTRAL';
    const wantsPageDisplay = adjusted.recommendedPage !== 'NONE';

    const state = lastDispatchedByDevice.get(deviceId) || null;
    let shouldDispatchEmotion = false;
    let shouldDispatchPage = false;
    let deduplicated = false;
    let cooldownRemainingMs = 0;
    let reason = 'Preview only (OLED sync disabled)';

    if (!dispatchOptIn) {
      reason = 'OLED sync toggle is OFF';
    } else if (!deviceOnline) {
      reason = 'ESP32-S3 is offline';
    } else {
      if (wantsPageDisplay) {
        const pageGap = state && state.page === adjusted.recommendedPage ? (nowMs - state.pageAtMs) : Infinity;
        if (pageGap < 6000) {
          deduplicated = true;
          cooldownRemainingMs = Math.max(0, 6000 - pageGap);
          reason = `Skipped duplicate ${adjusted.recommendedPage} page within cooldown`;
        } else {
          shouldDispatchPage = true;
          reason = `Contextual OLED page ${adjusted.recommendedPage} ready`;
        }
      }

      if (wantsEmotionExpress && !shouldDispatchPage) {
        const elapsedSinceAny = state ? (nowMs - state.atMs) : Infinity;
        const elapsedSinceSame = state && state.emotion === adjusted.emotion ? (nowMs - state.atMs) : Infinity;

        if (deviceSleeping) {
          reason = 'Device is sleeping; ambient chat emotion preserved night mode';
        } else if (elapsedSinceAny < minDispatchGapMs) {
          deduplicated = true;
          cooldownRemainingMs = Math.max(0, minDispatchGapMs - elapsedSinceAny);
          reason = 'Throttled rapid repeat emotion command';
        } else if (
          elapsedSinceSame < sameEmotionCooldownMs ||
          (currentDeviceEmotion === adjusted.emotion && elapsedSinceSame < sameEmotionCooldownMs)
        ) {
          deduplicated = true;
          cooldownRemainingMs = Math.max(0, sameEmotionCooldownMs - elapsedSinceSame);
          reason = `Device already showing ${adjusted.emotion}`;
        } else {
          shouldDispatchEmotion = true;
          reason = mappedFrom
            ? `Mapped ${mappedFrom} intent to supported ${adjusted.emotion} animation`
            : `Synced ${adjusted.emotion} reaction to OLED`;
        }
      } else if (!wantsEmotionExpress && !wantsPageDisplay) {
        reason = 'Calm conversational turn (no OLED override needed)';
      }
    }

    return {
      emotion: adjusted.emotion,
      moodHint: adjusted.moodHint,
      mappedFrom,
      recommendedPage: adjusted.recommendedPage,
      shouldExpressEmotion: wantsEmotionExpress,
      shouldDispatchEmotion,
      shouldDispatchPage,
      deduplicated,
      cooldownRemainingMs,
      reason,
      durationMs: adjusted.emotion === 'LOVE' || adjusted.emotion === 'EXCITED' ? 4000 : 3500
    };
  }

  function recordDispatched(deviceId, { emotion = null, page = null, nowMs = Date.now() }) {
    const prev = lastDispatchedByDevice.get(deviceId) || {};
    lastDispatchedByDevice.set(deviceId, {
      emotion: emotion || prev.emotion || null,
      atMs: emotion ? nowMs : (prev.atMs || 0),
      page: page || prev.page || null,
      pageAtMs: page ? nowMs : (prev.pageAtMs || 0)
    });
  }

  function resetDevice(deviceId) {
    lastDispatchedByDevice.delete(deviceId);
  }

  return {
    evaluate,
    recordDispatched,
    resetDevice
  };
}

module.exports = {
  createEmotionEngine,
  normalizeEmotionAlias,
  normalizeMoodHint,
  normalizeRecommendedPage,
  MOOD_HINT_TO_FIRMWARE
};
