export const PREF_DEFAULTS = {
  moodSyncEnabled: true,
  displayTextAlign: 'LEFT',
  displayTextSize: 'MEDIUM'
};

export function createDefaultPrefsMeta() {
  return {
    moodSyncUpdatedAt: 0,
    moodSyncDirty: false,
    alignUpdatedAt: 0,
    alignDirty: false,
    sizeUpdatedAt: 0,
    sizeDirty: false
  };
}

export function normalizeTextAlign(raw, fallback = PREF_DEFAULTS.displayTextAlign) {
  const up = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return ['LEFT', 'CENTER', 'RIGHT'].includes(up) ? up : fallback;
}

export function normalizeTextSize(raw, fallback = PREF_DEFAULTS.displayTextSize) {
  const up = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return ['SMALL', 'MEDIUM', 'LARGE', 'XLARGE'].includes(up) ? up : fallback;
}

export function readDashboardPrefsState(storage, keys) {
  const fallbackValues = { ...PREF_DEFAULTS };
  const hasExplicit = {
    moodSyncEnabled: false,
    displayTextAlign: false,
    displayTextSize: false
  };
  let meta = createDefaultPrefsMeta();

  if (!storage) {
    return { values: fallbackValues, hasExplicit, meta };
  }

  try {
    const rawMood = storage.getItem(keys.MOOD_SYNC_ENABLED);
    if (rawMood !== null) {
      hasExplicit.moodSyncEnabled = true;
      fallbackValues.moodSyncEnabled = rawMood === 'true';
    }

    const rawAlign = storage.getItem(keys.DISPLAY_TEXT_ALIGN);
    if (rawAlign !== null) {
      hasExplicit.displayTextAlign = true;
      fallbackValues.displayTextAlign = normalizeTextAlign(rawAlign);
    }

    const rawSize = storage.getItem(keys.DISPLAY_TEXT_SIZE);
    if (rawSize !== null) {
      hasExplicit.displayTextSize = true;
      fallbackValues.displayTextSize = normalizeTextSize(rawSize);
    }

    const rawMeta = storage.getItem(keys.DASHBOARD_PREFS_META);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta);
      if (parsed && typeof parsed === 'object') {
        meta = { ...meta, ...parsed };
      }
    }
  } catch {
    // Ignore storage parse failures safely
  }

  return { values: fallbackValues, hasExplicit, meta };
}

export function markPrefDirty(meta, field, nowMs = Date.now()) {
  const next = { ...(meta || createDefaultPrefsMeta()) };
  if (field === 'moodSyncEnabled') {
    next.moodSyncDirty = true;
    next.moodSyncUpdatedAt = nowMs;
  } else if (field === 'displayTextAlign') {
    next.alignDirty = true;
    next.alignUpdatedAt = nowMs;
  } else if (field === 'displayTextSize') {
    next.sizeDirty = true;
    next.sizeUpdatedAt = nowMs;
  }
  return next;
}

export function markPrefsSynced(meta, syncedFields, remoteUpdatedAtIso) {
  const next = { ...(meta || createDefaultPrefsMeta()) };
  const parsedTs = remoteUpdatedAtIso ? Date.parse(remoteUpdatedAtIso) : NaN;
  const ts = Number.isFinite(parsedTs) ? parsedTs : Date.now();

  if (syncedFields.moodSyncEnabled !== undefined) {
    next.moodSyncDirty = false;
    next.moodSyncUpdatedAt = Math.max(next.moodSyncUpdatedAt || 0, ts);
  }
  if (syncedFields.displayTextAlign !== undefined) {
    next.alignDirty = false;
    next.alignUpdatedAt = Math.max(next.alignUpdatedAt || 0, ts);
  }
  if (syncedFields.displayTextSize !== undefined) {
    next.sizeDirty = false;
    next.sizeUpdatedAt = Math.max(next.sizeUpdatedAt || 0, ts);
  }
  return next;
}

/**
 * Reconciles local dashboard preferences against remote backend settings.
 * Rules:
 * - Dirty local preferences (changed while offline/unauthenticated) NEVER get
 *   overwritten by stale remote values; instead they are returned in `dirtyPatch`
 *   to be flushed to backend immediately.
 * - Non-dirty fields accept remote values only when backend has an actual saved
 *   timestamp (`remoteUpdatedAt`) AND either the field was never explicitly set
 *   locally OR the remote timestamp is strictly newer than the local timestamp.
 */
export function reconcileRemoteSettings({
  localValues,
  hasExplicit,
  meta,
  remoteSettings,
  remoteUpdatedAt
}) {
  const curMeta = { ...createDefaultPrefsMeta(), ...(meta || {}) };
  const nextValues = { ...PREF_DEFAULTS, ...(localValues || {}) };
  const nextExplicit = { ...(hasExplicit || {}) };
  const dirtyPatch = {};
  const adoptedFields = {};

  if (curMeta.moodSyncDirty) {
    dirtyPatch.moodSyncEnabled = Boolean(nextValues.moodSyncEnabled);
  }
  if (curMeta.alignDirty) {
    dirtyPatch.displayTextAlign = normalizeTextAlign(nextValues.displayTextAlign);
  }
  if (curMeta.sizeDirty) {
    dirtyPatch.displayTextSize = normalizeTextSize(nextValues.displayTextSize);
  }

  const parsedRemoteTs = remoteUpdatedAt ? Date.parse(remoteUpdatedAt) : NaN;
  const remoteTs = Number.isFinite(parsedRemoteTs) ? parsedTsOrZero(parsedRemoteTs) : 0;

  if (remoteSettings && typeof remoteSettings === 'object' && remoteTs > 0) {
    if (
      !curMeta.moodSyncDirty &&
      typeof remoteSettings.moodSyncEnabled === 'boolean' &&
      (!nextExplicit.moodSyncEnabled || remoteTs > (curMeta.moodSyncUpdatedAt || 0))
    ) {
      nextValues.moodSyncEnabled = remoteSettings.moodSyncEnabled;
      nextExplicit.moodSyncEnabled = true;
      curMeta.moodSyncUpdatedAt = remoteTs;
      adoptedFields.moodSyncEnabled = true;
    }

    if (
      !curMeta.alignDirty &&
      typeof remoteSettings.displayTextAlign === 'string' &&
      (!nextExplicit.displayTextAlign || remoteTs > (curMeta.alignUpdatedAt || 0))
    ) {
      nextValues.displayTextAlign = normalizeTextAlign(remoteSettings.displayTextAlign);
      nextExplicit.displayTextAlign = true;
      curMeta.alignUpdatedAt = remoteTs;
      adoptedFields.displayTextAlign = true;
    }

    if (
      !curMeta.sizeDirty &&
      typeof remoteSettings.displayTextSize === 'string' &&
      (!nextExplicit.displayTextSize || remoteTs > (curMeta.sizeUpdatedAt || 0))
    ) {
      nextValues.displayTextSize = normalizeTextSize(remoteSettings.displayTextSize);
      nextExplicit.displayTextSize = true;
      curMeta.sizeUpdatedAt = remoteTs;
      adoptedFields.displayTextSize = true;
    }
  }

  return {
    nextValues,
    nextExplicit,
    nextMeta: curMeta,
    dirtyPatch,
    adoptedFields
  };
}

function parsedTsOrZero(n) {
  return Number.isFinite(n) && n > 0 ? n : 0;
}
