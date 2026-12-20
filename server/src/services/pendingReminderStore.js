const crypto = require('crypto');
const { AppError } = require('../utils/validators');

const DEFAULT_PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_ENTRIES = 100;
const MAX_CONSUMED_ENTRIES = 200;
const MAX_EXPIRED_ENTRIES = 100;

function makeSessionKey(deviceId, sessionId) {
  return `${String(deviceId)}::${String(sessionId || 'default')}`;
}

function createPendingReminderStore({
  ttlMs = DEFAULT_PENDING_TTL_MS,
  maxEntries = MAX_PENDING_ENTRIES,
  nowFn = () => Date.now()
} = {}) {
  const bySession = new Map();
  const byId = new Map();
  const consumedIds = new Map();
  const expiredIds = new Map();

  function recordExpired(entry) {
    if (!entry || !entry.intentId) return;
    expiredIds.set(entry.intentId, {
      deviceId: entry.deviceId,
      sessionKey: entry.sessionKey,
      expiredAt: nowFn()
    });
    while (expiredIds.size > MAX_EXPIRED_ENTRIES) {
      const oldest = expiredIds.keys().next().value;
      expiredIds.delete(oldest);
    }
  }

  function removeActiveEntry(entry) {
    if (!entry) return;
    byId.delete(entry.intentId);
    const currentSessionEntry = bySession.get(entry.sessionKey);
    if (currentSessionEntry && currentSessionEntry.intentId === entry.intentId) {
      bySession.delete(entry.sessionKey);
    }
  }

  function prune() {
    const nowMs = nowFn();
    for (const entry of byId.values()) {
      if (nowMs > entry.expiresAt) {
        removeActiveEntry(entry);
        recordExpired(entry);
      }
    }
    while (byId.size > maxEntries) {
      const oldestKey = byId.keys().next().value;
      const oldestEntry = byId.get(oldestKey);
      removeActiveEntry(oldestEntry);
    }
    while (consumedIds.size > MAX_CONSUMED_ENTRIES) {
      const oldest = consumedIds.keys().next().value;
      consumedIds.delete(oldest);
    }
  }

  function setPending({ deviceId, sessionId = 'default', intent }) {
    prune();
    const cleanDeviceId = String(deviceId || '').trim();
    const cleanSessionId = String(sessionId || 'default').trim() || 'default';
    const sessionKey = makeSessionKey(cleanDeviceId, cleanSessionId);

    const existing = bySession.get(sessionKey);
    if (existing) {
      removeActiveEntry(existing);
    }

    const nowMs = nowFn();
    const entry = {
      intentId: crypto.randomUUID(),
      deviceId: cleanDeviceId,
      sessionId: cleanSessionId,
      sessionKey,
      intent: structuredClone(intent),
      createdAt: nowMs,
      expiresAt: nowMs + ttlMs,
      confirming: false
    };

    byId.set(entry.intentId, entry);
    bySession.set(sessionKey, entry);
    return structuredClone(entry);
  }

  function getSessionEntryStatus(deviceId, sessionId = 'default') {
    const sessionKey = makeSessionKey(deviceId, sessionId);
    const entry = bySession.get(sessionKey);
    if (!entry) {
      return { status: 'NONE', entry: null };
    }
    if (nowFn() > entry.expiresAt) {
      removeActiveEntry(entry);
      recordExpired(entry);
      return { status: 'EXPIRED', entry: structuredClone(entry) };
    }
    return { status: 'ACTIVE', entry: structuredClone(entry) };
  }

  function getActiveForSession(deviceId, sessionId = 'default') {
    const status = getSessionEntryStatus(deviceId, sessionId);
    return status.status === 'ACTIVE' ? status.entry : null;
  }

  function getByIntentId(intentId, authorizedDeviceId) {
    const cleanId = String(intentId || '').trim();
    if (!cleanId) return { status: 'NOT_FOUND', entry: null };

    if (consumedIds.has(cleanId)) {
      const consumed = consumedIds.get(cleanId);
      if (authorizedDeviceId && consumed.deviceId !== authorizedDeviceId) {
        throw new AppError(403, 'DEVICE_ACCESS_FORBIDDEN', 'Pending reminder belongs to another device');
      }
      return {
        status: 'ALREADY_CONFIRMED',
        entry: null,
        result: consumed.result ? structuredClone(consumed.result) : null
      };
    }

    const entry = byId.get(cleanId);
    if (entry) {
      if (authorizedDeviceId && entry.deviceId !== authorizedDeviceId) {
        throw new AppError(403, 'DEVICE_ACCESS_FORBIDDEN', 'Pending reminder belongs to another device');
      }
      if (nowFn() > entry.expiresAt) {
        removeActiveEntry(entry);
        recordExpired(entry);
        return { status: 'EXPIRED', entry: structuredClone(entry) };
      }
      return { status: 'ACTIVE', entry: structuredClone(entry) };
    }

    if (expiredIds.has(cleanId)) {
      const expired = expiredIds.get(cleanId);
      if (authorizedDeviceId && expired.deviceId !== authorizedDeviceId) {
        throw new AppError(403, 'DEVICE_ACCESS_FORBIDDEN', 'Pending reminder belongs to another device');
      }
      return { status: 'EXPIRED', entry: null };
    }

    return { status: 'NOT_FOUND', entry: null };
  }

  function updatePending(intentId, authorizedDeviceId, patchOrUpdater) {
    const lookup = getByIntentId(intentId, authorizedDeviceId);
    if (lookup.status !== 'ACTIVE') {
      return lookup;
    }
    const live = byId.get(intentId);
    const updatedIntent = typeof patchOrUpdater === 'function'
      ? patchOrUpdater(structuredClone(live.intent))
      : { ...live.intent, ...patchOrUpdater };
    live.intent = structuredClone(updatedIntent);
    live.expiresAt = nowFn() + ttlMs;
    return { status: 'ACTIVE', entry: structuredClone(live) };
  }

  function beginConfirm(intentId, authorizedDeviceId) {
    const lookup = getByIntentId(intentId, authorizedDeviceId);
    if (lookup.status !== 'ACTIVE') {
      return lookup;
    }
    const live = byId.get(intentId);
    if (live.confirming) {
      throw new AppError(409, 'CONFIRMATION_IN_PROGRESS', 'This reminder confirmation is already being processed');
    }
    live.confirming = true;
    return { status: 'READY', entry: structuredClone(live) };
  }

  function finishConfirm(intentId, resultSummary = null) {
    const live = byId.get(intentId);
    if (!live) return false;
    removeActiveEntry(live);
    consumedIds.set(intentId, {
      deviceId: live.deviceId,
      sessionKey: live.sessionKey,
      confirmedAt: nowFn(),
      result: resultSummary ? structuredClone(resultSummary) : null
    });
    prune();
    return true;
  }

  function abortConfirm(intentId) {
    const live = byId.get(intentId);
    if (!live) return false;
    live.confirming = false;
    return true;
  }

  function cancelPending({ intentId = null, deviceId, sessionId = 'default' }) {
    if (intentId) {
      const lookup = getByIntentId(intentId, deviceId);
      if (lookup.status !== 'ACTIVE') {
        return { cancelled: false, status: lookup.status, entry: null };
      }
      const live = byId.get(intentId);
      removeActiveEntry(live);
      return { cancelled: true, status: 'CANCELLED', entry: structuredClone(live) };
    }

    const sessionStatus = getSessionEntryStatus(deviceId, sessionId);
    if (sessionStatus.status !== 'ACTIVE') {
      return { cancelled: false, status: sessionStatus.status, entry: null };
    }
    const live = byId.get(sessionStatus.entry.intentId);
    removeActiveEntry(live);
    return { cancelled: true, status: 'CANCELLED', entry: structuredClone(live) };
  }

  function clearSession(deviceId, sessionId = 'default') {
    const sessionKey = makeSessionKey(deviceId, sessionId);
    const live = bySession.get(sessionKey);
    if (live) {
      removeActiveEntry(live);
    }
    for (const [expId, exp] of expiredIds.entries()) {
      if (exp.sessionKey === sessionKey) {
        expiredIds.delete(expId);
      }
    }
  }

  return {
    setPending,
    getActiveForSession,
    getSessionEntryStatus,
    getByIntentId,
    updatePending,
    beginConfirm,
    finishConfirm,
    abortConfirm,
    cancelPending,
    clearSession
  };
}

module.exports = {
  DEFAULT_PENDING_TTL_MS,
  createPendingReminderStore
};
