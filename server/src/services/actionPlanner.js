const { VALID_EMOTIONS, VALID_PAGES } = require('../utils/validators');
const { matchLanguageHints } = require('../ai/chittiLanguagePatterns');

const ACTION_TYPES = ['NONE', 'WAKE', 'SLEEP', 'EMOTION', 'PAGE', 'CUSTOM_TEXT'];
const SUPPORTED_PAGE_SET = new Set(VALID_PAGES.filter((p) => p !== 'FACE'));
const DEFAULT_WAKE_OVERRIDE_MS = 10 * 60 * 1000;

function hasNonDeviceWakeGuard(text) {
  const lower = String(text || '').toLowerCase();
  if (/\b(?:i|i'?m|i am|we|he|she|they|my\s+\w+)\s+(?:\w+\s+){0,2}(?:wake\s*up|waking\s*up|get\s*up|stay\s+awake)\b/i.test(lower)) {
    return true;
  }
  if (/\b(?:wake\s*up|get\s*up)\s+(?:at|around|before|after|early|late)\b/i.test(lower)) {
    return true;
  }
  if (/\b(?:don'?t|do\s+not|never)\s+(?:wake|get\s+up)\b/i.test(lower)) {
    return true;
  }
  if (/\bi\s+(?:don'?t|didn'?t|do\s+not)\s+sleep\b/i.test(lower)) {
    return true;
  }
  return false;
}

function hasNonDeviceSleepGuard(text) {
  const lower = String(text || '').toLowerCase();
  if (/\b(?:don'?t|do\s+not|never|not|thoongadha)\s+(?:go\s+to\s+)?sleep\b/i.test(lower)) {
    return true;
  }
  if (/\b(?:i|i'?m|i am|we|my\s+\w+)\s+(?:\w+\s+){0,3}(?:need\s+(?:some\s+)?rest|take\s+(?:some\s+)?rest|going\s+to\s+sleep|want\s+to\s+sleep|tired|sleepy)\b/i.test(lower)) {
    return true;
  }
  if (/\b(?:did\s+you|are\s+you|were\s+you)\s+sleep(?:ing)?\??\b/i.test(lower)) {
    return true;
  }
  return false;
}

function hasNonClockTimeGuard(text) {
  const lower = String(text || '').toLowerCase();
  return /\b(?:last|next|that|this|first|one|every|some|any|long)\s+time\b/i.test(lower);
}

/**
 * Priority-ordered Physical Action Engine (Priority 1..5):
 *   1. Explicit user WAKE command
 *   2. Explicit user SLEEP command
 *   3. Explicit user EMOTION / PAGE / CUSTOM_TEXT command
 *   4. Contextual conversational emotion (delegated to emotionEngine)
 *   5. Firmware automatic night / idle behavior
 *
 * Separates user-authorized physical hardware actions from passive mood sync,
 * and bridges v4.3.0 night-sleep constraints cleanly without firmware reflashing.
 */
function createActionPlanner({ wakeOverrideDurationMs = DEFAULT_WAKE_OVERRIDE_MS } = {}) {
  const wakeOverrideUntilByDevice = new Map();

  function clearWakeOverride(deviceId) {
    wakeOverrideUntilByDevice.delete(deviceId);
  }

  function isWakeOverrideActive(deviceId, nowMs = Date.now()) {
    const entry = wakeOverrideUntilByDevice.get(deviceId);
    if (!entry) return false;
    const until = typeof entry === 'number' ? entry : entry.until;
    if (nowMs >= until) {
      wakeOverrideUntilByDevice.delete(deviceId);
      return false;
    }
    return true;
  }

  /**
   * Reconciles any active WAKE override against live device telemetry and queued commands.
   * Clears stale overrides automatically when confirmed telemetry indicates the device
   * returned to sleep and no newly authorized WAKE command is pending/delivered.
   */
  function reconcileWakeOverride(
    deviceId,
    { device = null, pendingCommands = null, recentCommands = null, nowMs = Date.now() } = {}
  ) {
    const entry = wakeOverrideUntilByDevice.get(deviceId);
    if (!entry) return false;
    if (typeof entry === 'number') {
      if (nowMs >= entry) {
        wakeOverrideUntilByDevice.delete(deviceId);
        return false;
      }
      return true;
    }

    if (nowMs >= entry.until) {
      wakeOverrideUntilByDevice.delete(deviceId);
      return false;
    }

    const newerSleepCommand = Array.isArray(recentCommands) || Array.isArray(pendingCommands)
      ? [...(Array.isArray(pendingCommands) ? pendingCommands : []), ...(Array.isArray(recentCommands) ? recentCommands : [])]
      : [];

    let maxSleepMs = -Infinity;
    let maxWakeCmdMs = -Infinity;
    let maxWakeAckAfterDeviceMs = false;
    let hasPendingWake = false;
    const pendingKnown = Array.isArray(pendingCommands);

    if (pendingKnown) {
      hasPendingWake = pendingCommands.some(
        (c) => c.type === 'WAKE' && (c.status === 'PENDING' || c.status === 'DELIVERED')
      );
    }

    const lastSeenMs = device
      ? (typeof device.lastSeenMs === 'number'
          ? device.lastSeenMs
          : (device.lastSeenAt ? Date.parse(device.lastSeenAt) : NaN))
      : NaN;

    for (const c of newerSleepCommand) {
      if (!c || !c.createdAt) continue;
      const createdMs = Date.parse(c.createdAt);
      if (!Number.isFinite(createdMs)) continue;
      if (c.type === 'SLEEP' && createdMs > maxSleepMs) {
        maxSleepMs = createdMs;
      }
      if (c.type === 'WAKE') {
        if (createdMs > maxWakeCmdMs) maxWakeCmdMs = createdMs;
        if (c.status === 'ACKNOWLEDGED' && c.acknowledgedAt && Number.isFinite(lastSeenMs)) {
          const ackMs = Date.parse(c.acknowledgedAt);
          if (Number.isFinite(ackMs) && ackMs > lastSeenMs) {
            maxWakeAckAfterDeviceMs = true;
          }
        }
      }
    }

    const effectiveWakeMs = Math.max(entry.activatedAt, maxWakeCmdMs);
    if (Number.isFinite(maxSleepMs) && maxSleepMs >= effectiveWakeMs) {
      wakeOverrideUntilByDevice.delete(deviceId);
      return false;
    }

    if (device && device.online === false) {
      wakeOverrideUntilByDevice.delete(deviceId);
      return false;
    }

    if (device?.online && device?.status) {
      if (device.status.sleeping === false) {
        entry.sawAwake = true;
        return true;
      }

      if (device.status.sleeping === true) {
        if (hasPendingWake) {
          return true;
        }
        // Device snapshot predates the WAKE acknowledgement (Promise.all concurrency window)
        if (maxWakeAckAfterDeviceMs) {
          return true;
        }
        if (entry.sawAwake) {
          wakeOverrideUntilByDevice.delete(deviceId);
          return false;
        }
        if (pendingKnown && Number.isFinite(lastSeenMs) && lastSeenMs > entry.activatedAt) {
          wakeOverrideUntilByDevice.delete(deviceId);
          return false;
        }
      }
    }

    return true;
  }

  function resolveActionIntent({ userMessage, aiResult }) {
    const hints = matchLanguageHints(userMessage);
    const aiAction = ACTION_TYPES.includes(aiResult.actionType) ? aiResult.actionType : 'NONE';
    const isQuestionAboutSleep = hints.some((h) => h.id === 'tg_question_sleep');
    const isUserOwnTired = hints.some((h) => h.id === 'em_user_sleepy');

    let finalAction = aiAction;
    let explicitAction = Boolean(aiResult.explicitAction);
    let targetEmotion = VALID_EMOTIONS.includes(aiResult.emotion) ? aiResult.emotion : 'NEUTRAL';
    let targetPage = SUPPORTED_PAGE_SET.has(aiResult.recommendedPage) ? aiResult.recommendedPage : 'NONE';
    let priorityTier = 4; // Default: contextual emotion / conversation
    let source = 'gemini_intent';

    // Guard self-referential / non-device-directed phrases ("I wake up at 6", "I need rest", "Don't sleep")
    const wakeGuarded = hasNonDeviceWakeGuard(userMessage);
    const sleepGuarded = hasNonDeviceSleepGuard(userMessage);
    const clockGuarded = hasNonClockTimeGuard(userMessage);

    if (finalAction === 'WAKE' && wakeGuarded) {
      finalAction = 'NONE';
      explicitAction = false;
      source = 'intent_guard:non_device_wake';
    } else if (finalAction === 'SLEEP' && sleepGuarded) {
      finalAction = 'NONE';
      explicitAction = false;
      source = 'intent_guard:non_device_sleep';
    } else if (finalAction === 'PAGE' && targetPage === 'CLOCK' && clockGuarded) {
      finalAction = 'NONE';
      explicitAction = false;
      targetPage = 'NONE';
      source = 'intent_guard:non_clock_time';
    }

    // Safety disambiguation using structured multilingual registry hints
    const wakeHint = wakeGuarded ? null : hints.find((h) => h.expectedAction === 'WAKE');
    const sleepHint = sleepGuarded ? null : hints.find((h) => h.expectedAction === 'SLEEP');
    const explicitEmoHint = hints.find((h) => h.category === 'EXPLICIT_EMOTION');
    const pageHint = hints.find((h) => h.expectedAction === 'PAGE' && !(h.expectedPage === 'CLOCK' && clockGuarded));

    if (wakeHint && finalAction === 'NONE') {
      finalAction = 'WAKE';
      explicitAction = true;
      targetEmotion = 'HAPPY';
      source = `multilingual_hint:${wakeHint.id}`;
    } else if (sleepHint && !isQuestionAboutSleep && !isUserOwnTired && finalAction === 'NONE') {
      finalAction = 'SLEEP';
      explicitAction = true;
      targetEmotion = 'SLEEPY';
      source = `multilingual_hint:${sleepHint.id}`;
    } else if (explicitEmoHint && (finalAction === 'NONE' || targetEmotion !== explicitEmoHint.supportedEmotion)) {
      finalAction = 'EMOTION';
      explicitAction = true;
      targetEmotion = explicitEmoHint.supportedEmotion;
      source = `multilingual_hint:${explicitEmoHint.id}`;
    } else if (pageHint && targetPage === 'NONE') {
      targetPage = pageHint.expectedPage;
      if (finalAction === 'NONE') {
        finalAction = 'PAGE';
        explicitAction = true;
        source = `multilingual_hint:${pageHint.id}`;
      }
    }

    // Assign strict command priority
    if (finalAction === 'WAKE') {
      priorityTier = 1;
    } else if (finalAction === 'SLEEP') {
      priorityTier = 2;
    } else if (
      (finalAction === 'EMOTION' && explicitAction) ||
      finalAction === 'PAGE' ||
      finalAction === 'CUSTOM_TEXT'
    ) {
      priorityTier = 3;
    } else {
      finalAction = 'NONE';
      priorityTier = 4;
    }

    return {
      actionType: finalAction,
      explicitAction,
      priorityTier,
      targetEmotion,
      targetPage,
      source
    };
  }

  function buildExecutionPlan({
    deviceId,
    intent,
    device,
    executeActions = false,
    pendingCommands = null,
    recentCommands = null,
    nowMs = Date.now()
  }) {
    const deviceOnline = Boolean(device?.online);
    const deviceSleeping = Boolean(device?.status?.sleeping);
    const nightNow = Boolean(device?.status?.nightNow);
    const wakeOverrideActive = intent.actionType === 'WAKE'
      ? isWakeOverrideActive(deviceId, nowMs)
      : reconcileWakeOverride(deviceId, { device, pendingCommands, recentCommands, nowMs });

    if (intent.actionType === 'NONE') {
      return {
        authorized: executeActions,
        shouldExecute: false,
        commandsToQueue: [],
        wakeOverrideActive,
        statusLabel: 'NO_ACTION_REQUESTED'
      };
    }

    if (!executeActions) {
      return {
        authorized: false,
        shouldExecute: false,
        commandsToQueue: [],
        wakeOverrideActive,
        statusLabel: 'ACTION_AUTHORIZATION_OFF'
      };
    }

    if (!deviceOnline) {
      return {
        authorized: true,
        shouldExecute: false,
        commandsToQueue: [],
        wakeOverrideActive,
        statusLabel: 'DEVICE_OFFLINE'
      };
    }

    const commandsToQueue = [];

    if (intent.actionType === 'WAKE') {
      wakeOverrideUntilByDevice.set(deviceId, {
        activatedAt: nowMs,
        until: nowMs + wakeOverrideDurationMs,
        sawAwake: false
      });
      commandsToQueue.push({ type: 'WAKE', payload: {} });
      // In v4.3.0, nightNow sets baseEmo = SLEEPY and NIGHT_SLEEP_AFTER_MS = 40s.
      // Queueing a high-priority HAPPY/NEUTRAL expression right after WAKE ensures
      // the OLED immediately shows alert bright eyes instead of heavy night lids.
      if (deviceSleeping || nightNow) {
        commandsToQueue.push({
          type: 'EMOTION',
          payload: {
            emotion: intent.targetEmotion === 'SLEEPY' ? 'HAPPY' : (intent.targetEmotion || 'HAPPY'),
            durationMs: 15000,
            priority: 3,
            wakeIfSleeping: true
          }
        });
      }
      return {
        authorized: true,
        shouldExecute: true,
        commandsToQueue,
        wakeOverrideActive: true,
        statusLabel: 'QUEUED_FOR_DEVICE'
      };
    }

    if (intent.actionType === 'SLEEP') {
      wakeOverrideUntilByDevice.delete(deviceId);
      commandsToQueue.push({ type: 'SLEEP', payload: {} });
      return {
        authorized: true,
        shouldExecute: true,
        commandsToQueue,
        wakeOverrideActive: false,
        statusLabel: 'QUEUED_FOR_DEVICE'
      };
    }

    if (intent.actionType === 'PAGE' && intent.targetPage !== 'NONE') {
      commandsToQueue.push({
        type: 'PAGE',
        payload: {
          page: intent.targetPage,
          durationMs: 8000,
          wakeIfSleeping: true
        }
      });
      return {
        authorized: true,
        shouldExecute: true,
        commandsToQueue,
        wakeOverrideActive,
        statusLabel: 'QUEUED_FOR_DEVICE'
      };
    }

    if (intent.actionType === 'EMOTION') {
      // Explicit emotion request MUST use priority 3 (PR_HIGH) and wakeIfSleeping=true
      // so v4.3.0 never silently ignores ANGRY/HAPPY while asleep or in night mode.
      commandsToQueue.push({
        type: 'EMOTION',
        payload: {
          emotion: intent.targetEmotion,
          durationMs: 6000,
          priority: 3,
          wakeIfSleeping: true
        }
      });
      return {
        authorized: true,
        shouldExecute: true,
        commandsToQueue,
        wakeOverrideActive,
        statusLabel: 'QUEUED_FOR_DEVICE'
      };
    }

    return {
      authorized: true,
      shouldExecute: false,
      commandsToQueue: [],
      wakeOverrideActive,
      statusLabel: 'UNSUPPORTED_ACTION'
    };
  }

  return {
    resolveActionIntent,
    buildExecutionPlan,
    isWakeOverrideActive,
    reconcileWakeOverride,
    clearWakeOverride
  };
}

module.exports = {
  createActionPlanner,
  ACTION_TYPES
};
