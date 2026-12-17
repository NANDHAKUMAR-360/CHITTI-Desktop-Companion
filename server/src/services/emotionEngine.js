const { VALID_EMOTIONS, VALID_PAGES } = require('../utils/validators');

const SUPPORTED_EMOTION_SET = new Set(VALID_EMOTIONS);
const SUPPORTED_CONTEXT_PAGES = new Set(['CLOCK', 'WEATHER', 'TODAY', 'WATERLOG']);

const MOOD_HINT_TO_FIRMWARE = {
  CALM: 'NEUTRAL',
  NEUTRAL: 'NEUTRAL',
  HAPPY: 'HAPPY',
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
  TIRED: 'SLEEPY',
  SLEEPY: 'SLEEPY',
  ANGRY: 'ANGRY',
  DIZZY: 'DIZZY'
};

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
    let finalEmotion = SUPPORTED_EMOTION_SET.has(emotion) ? emotion : 'NEUTRAL';
    let finalMoodHint = normalizeMoodHint(moodHint, finalEmotion);
    let finalPage = normalizeRecommendedPage(recommendedPage);

    // Guard clear conversational intent so keywords alone don't override meaning,
    // while obvious emotional cues never downgrade into flat NEUTRAL.
    if (/\b(i love you|love you chitti|you'?re so cute|miss you)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'CURIOUS') {
        finalEmotion = 'LOVE';
        finalMoodHint = finalMoodHint === 'SHY' ? 'SHY' : 'AFFECTIONATE';
      }
    } else if (/\b(won first|first prize|passed my|got selected|completed my project|good news|yay)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'HAPPY') {
        finalEmotion = 'EXCITED';
        finalMoodHint = 'EXCITED';
      }
    } else if (/\b(going to sleep|good\s*night|so sleepy|exhausted|feel sleepy)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'SAD') {
        finalEmotion = 'SLEEPY';
        finalMoodHint = 'TIRED';
      }
    } else if (/\b(feel lonely|feeling low|feeling down|really sad|had a bad day|stressed)\b/.test(lower)) {
      if (finalEmotion === 'NEUTRAL' || finalEmotion === 'EXCITED') {
        finalEmotion = 'SAD';
        finalMoodHint = 'COMFORTING';
      }
    }

    if (finalPage === 'NONE') {
      if (/\b(what time|current time|time now|what'?s the time)\b/.test(lower)) {
        finalPage = 'CLOCK';
      } else if (/\b(how is the weather|what'?s the weather|temperature|raining|weather today)\b/.test(lower)) {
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
  normalizeMoodHint,
  normalizeRecommendedPage,
  MOOD_HINT_TO_FIRMWARE
};
