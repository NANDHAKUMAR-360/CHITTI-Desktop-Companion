const fs = require('fs/promises');
const path = require('path');
const {
  applyCreatePersistentReminder,
  applyDailyWaterIntakeUpdate,
  applyExpireReminder,
  applyHydrationConfigUpdate,
  applyRecordReminderDismissal,
  applySnoozeReminder,
  applyUpdateReminderDisplayState,
  buildActiveReminderSummary,
  normalizeReminderPersistenceFields,
  sortQueuedReminders
} = require('./reminderStorageHelpers');

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Persistent local JSON storage service with in-memory read cache,
 * serialized write queue, unique temp files, and Windows rename retries.
 * All methods remain async so SupabaseStorageService stays drop-in compatible.
 */
class JsonStorageService {
  constructor(filePath, logger) {
    this.filePath = filePath;
    this.logger = logger;
    this.writeQueue = Promise.resolve();
    this.initPromise = null;
    this.initialized = false;
    this.cache = null;
    this.writeSeq = 0;
  }

  getType() {
    return 'json-file';
  }

  defaultState() {
    return {
      version: 3,
      devices: {},
      commands: {},
      calendarEvents: {},
      reminders: {},
      reminderLogs: {},
      settings: {},
      hydration: {}
    };
  }

  async init() {
    if (this.initialized && this.cache) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      try {
        const raw = await fs.readFile(this.filePath, 'utf8');
        if (!raw.trim()) {
          this.cache = this.defaultState();
          await this.#writeRawState(this.cache);
        } else {
          const parsed = JSON.parse(raw);
          this.cache = {
            ...this.defaultState(),
            ...parsed
          };
        }
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          this.cache = this.defaultState();
          await this.#writeRawState(this.cache);
          this.logger.info('Initialized local JSON store', { storageFile: this.filePath });
        } else {
          throw err;
        }
      }
      this.initialized = true;
    })().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  async #readState() {
    await this.init();
    return this.cache;
  }

  async #writeRawState(state) {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    this.writeSeq += 1;
    const tmpPath = `${this.filePath}.${process.pid}.${this.writeSeq}.tmp`;
    const payload = JSON.stringify(state, null, 2);

    try {
      await fs.writeFile(tmpPath, payload, 'utf8');
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          await fs.rename(tmpPath, this.filePath);
          return;
        } catch (err) {
          if (!err || !RETRYABLE_FS_CODES.has(err.code) || attempt === 4) {
            throw err;
          }
          await sleep(15 * (attempt + 1));
        }
      }
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  async #withTransaction(mutator) {
    const run = async () => {
      const current = await this.#readState();
      const draft = structuredClone(current);
      const result = await mutator(draft);
      await this.#writeRawState(draft);
      this.cache = draft;
      return result;
    };
    const next = this.writeQueue.then(run, run);
    this.writeQueue = next.catch(() => {});
    return next;
  }

  async getDevice(deviceId) {
    const state = await this.#readState();
    return state.devices[deviceId] ? structuredClone(state.devices[deviceId]) : null;
  }

  async upsertDevice(deviceId, updater) {
    return this.#withTransaction((state) => {
      const current = state.devices[deviceId] || null;
      const updated = updater(current);
      state.devices[deviceId] = updated;
      return structuredClone(updated);
    });
  }

  async getDeviceCommands(deviceId) {
    const state = await this.#readState();
    return Array.isArray(state.commands[deviceId])
      ? structuredClone(state.commands[deviceId])
      : [];
  }

  async getDeviceCommandById(deviceId, commandId) {
    const state = await this.#readState();
    const list = Array.isArray(state.commands[deviceId]) ? state.commands[deviceId] : [];
    const found = list.find((c) => c.id === commandId);
    return found ? structuredClone(found) : null;
  }

  async insertDeviceCommand(deviceId, command, pruneFn = null) {
    return this.#withTransaction((state) => {
      const list = Array.isArray(state.commands[deviceId]) ? [...state.commands[deviceId]] : [];
      list.push(command);
      state.commands[deviceId] = pruneFn ? pruneFn(list) : list;
      return structuredClone(command);
    });
  }

  async mutateDeviceCommands(deviceId, mutator) {
    return this.#withTransaction((state) => {
      const list = Array.isArray(state.commands[deviceId]) ? [...state.commands[deviceId]] : [];
      const { nextList, result } = mutator(list);
      state.commands[deviceId] = nextList;
      return structuredClone(result);
    });
  }

  async getSchedules(deviceId) {
    const state = await this.#readState();
    return {
      calendarEvents: structuredClone(state.calendarEvents[deviceId] || []),
      reminders: structuredClone(state.reminders[deviceId] || []),
      reminderLogs: structuredClone(state.reminderLogs[deviceId] || [])
    };
  }

  async getEvents(deviceId) {
    const state = await this.#readState();
    return Array.isArray(state.calendarEvents[deviceId])
      ? structuredClone(state.calendarEvents[deviceId])
      : [];
  }

  async mutateEvents(deviceId, mutator) {
    return this.#withTransaction((state) => {
      const list = Array.isArray(state.calendarEvents[deviceId]) ? [...state.calendarEvents[deviceId]] : [];
      const { nextList, result } = mutator(list);
      state.calendarEvents[deviceId] = nextList;
      return structuredClone(result);
    });
  }

  async getReminders(deviceId) {
    const state = await this.#readState();
    return Array.isArray(state.reminders[deviceId])
      ? structuredClone(state.reminders[deviceId]).map(normalizeReminderPersistenceFields)
      : [];
  }

  async mutateReminders(deviceId, mutator) {
    return this.#withTransaction((state) => {
      const list = Array.isArray(state.reminders[deviceId]) ? [...state.reminders[deviceId]] : [];
      const { nextList, result } = mutator(list);
      state.reminders[deviceId] = nextList;
      return structuredClone(result);
    });
  }

  async createPersistentReminder(deviceId, reminder, options = {}) {
    return this.mutateReminders(deviceId, (list) =>
      applyCreatePersistentReminder(list, deviceId, reminder, options)
    );
  }

  async updateReminderDisplayState(deviceId, reminderId, patch) {
    return this.mutateReminders(deviceId, (list) =>
      applyUpdateReminderDisplayState(list, reminderId, patch)
    );
  }

  async recordReminderDismissal(deviceId, reminderId, dismissal = {}) {
    const { returnMeta = false, ...dismissOpts } = dismissal || {};
    return this.#withTransaction((state) => {
      const list = Array.isArray(state.reminders[deviceId]) ? [...state.reminders[deviceId]] : [];
      const { nextList, result, deduplicated, stale } = applyRecordReminderDismissal(list, reminderId, dismissOpts);
      state.reminders[deviceId] = nextList;

      if (!stale) {
        const logs = Array.isArray(state.reminderLogs[deviceId]) ? [...state.reminderLogs[deviceId]] : [];
        const effectiveSlot = result.lastDismissedSlot || result.lastSlotKey || null;
        state.reminderLogs[deviceId] = logs.map((entry) => {
          if (entry.reminderId !== reminderId) return entry;
          if (effectiveSlot && entry.slotKey && entry.slotKey !== effectiveSlot) return entry;
          return {
            ...entry,
            dismissedAt: result.dismissedAt,
            dismissSource: result.dismissSource
          };
        });
      }
      if (returnMeta) {
        return structuredClone({ reminder: result, deduplicated: Boolean(deduplicated), stale: Boolean(stale) });
      }
      return structuredClone(result);
    });
  }

  async getActiveReminderState(deviceId) {
    const reminders = await this.getReminders(deviceId);
    return buildActiveReminderSummary(reminders);
  }

  async getQueuedReminders(deviceId, { includeDisplayed = false } = {}) {
    const reminders = await this.getReminders(deviceId);
    const states = includeDisplayed ? new Set(['DISPLAYED', 'QUEUED']) : new Set(['QUEUED']);
    return sortQueuedReminders(reminders.filter((r) => states.has(r.displayState)));
  }

  async snoozeReminder(deviceId, reminderId, snoozeOptions) {
    return this.mutateReminders(deviceId, (list) =>
      applySnoozeReminder(list, reminderId, snoozeOptions)
    );
  }

  async expireReminder(deviceId, reminderId, expireOptions = {}) {
    return this.mutateReminders(deviceId, (list) =>
      applyExpireReminder(list, reminderId, expireOptions)
    );
  }

  async listReminderDeviceIds() {
    const state = await this.#readState();
    return Object.keys(state.reminders || {});
  }

  async appendReminderLog(deviceId, entry) {
    return this.#withTransaction((state) => {
      const logs = Array.isArray(state.reminderLogs[deviceId]) ? [...state.reminderLogs[deviceId]] : [];
      logs.push(entry);
      state.reminderLogs[deviceId] = logs.slice(-50);
      return structuredClone(entry);
    });
  }

  async getSettings(deviceId) {
    const state = await this.#readState();
    return state.settings?.[deviceId] ? structuredClone(state.settings[deviceId]) : null;
  }

  async upsertSettings(deviceId, updater) {
    return this.#withTransaction((state) => {
      if (!state.settings) state.settings = {};
      const current = state.settings[deviceId] || null;
      const updated = updater(current);
      state.settings[deviceId] = updated;
      return structuredClone(updated);
    });
  }

  async getHydrationState(deviceId) {
    const state = await this.#readState();
    return state.hydration?.[deviceId] ? structuredClone(state.hydration[deviceId]) : null;
  }

  async saveHydrationConfig(deviceId, configPatch) {
    return this.#withTransaction((state) => {
      if (!state.hydration) state.hydration = {};
      const current = state.hydration[deviceId] || null;
      const updated = applyHydrationConfigUpdate(current, deviceId, configPatch);
      state.hydration[deviceId] = updated;
      return structuredClone(updated);
    });
  }

  async updateDailyWaterIntake(deviceId, intakePatch) {
    return this.#withTransaction((state) => {
      if (!state.hydration) state.hydration = {};
      const current = state.hydration[deviceId] || null;
      const { _deduplicatedOp, ...cleanUpdated } = applyDailyWaterIntakeUpdate(current, deviceId, intakePatch);
      if (!_deduplicatedOp) {
        state.hydration[deviceId] = cleanUpdated;
      }
      return {
        ...structuredClone(cleanUpdated),
        deduplicatedOp: Boolean(_deduplicatedOp)
      };
    });
  }
}

module.exports = { JsonStorageService };
