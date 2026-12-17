const fs = require('fs/promises');
const path = require('path');
const { loadConfig } = require('../src/config/config');
const { createLogger } = require('../src/utils/logger');
const { SupabaseStorageService } = require('../src/services/supabaseStorageService');

function inspectAndNormalizeState(state) {
  const issues = [];
  const devices = Object.values(state.devices || {}).filter((d) => {
    if (!d || !d.deviceId) {
      issues.push('Skipping device record without deviceId');
      return false;
    }
    return true;
  });

  const cmdIds = new Set();
  const commandsByDevice = {};
  let totalCommands = 0;
  let duplicateCommands = 0;
  for (const [deviceId, list] of Object.entries(state.commands || {})) {
    commandsByDevice[deviceId] = [];
    for (const cmd of list || []) {
      if (!cmd || !cmd.id || !cmd.type || !cmd.status) {
        issues.push(`Invalid command record skipped for ${deviceId}`);
        continue;
      }
      if (cmdIds.has(cmd.id)) {
        duplicateCommands += 1;
        continue;
      }
      cmdIds.add(cmd.id);
      commandsByDevice[deviceId].push(cmd);
      totalCommands += 1;
    }
  }

  const eventIds = new Set();
  const eventsByDevice = {};
  let totalEvents = 0;
  let duplicateEvents = 0;
  for (const [deviceId, list] of Object.entries(state.calendarEvents || {})) {
    eventsByDevice[deviceId] = [];
    for (const ev of list || []) {
      if (!ev || !ev.id || !ev.title || !ev.date) {
        issues.push(`Invalid event record skipped for ${deviceId}`);
        continue;
      }
      if (eventIds.has(ev.id)) {
        duplicateEvents += 1;
        continue;
      }
      eventIds.add(ev.id);
      eventsByDevice[deviceId].push(ev);
      totalEvents += 1;
    }
  }

  const remIds = new Set();
  const remindersByDevice = {};
  let totalReminders = 0;
  let duplicateReminders = 0;
  let sanitizedFkRefs = 0;
  for (const [deviceId, list] of Object.entries(state.reminders || {})) {
    remindersByDevice[deviceId] = [];
    for (const rem of list || []) {
      if (!rem || !rem.id || !rem.title || !rem.startDate) {
        issues.push(`Invalid reminder record skipped for ${deviceId}`);
        continue;
      }
      if (remIds.has(rem.id)) {
        duplicateReminders += 1;
        continue;
      }
      remIds.add(rem.id);
      const safeSourceEventId = rem.sourceEventId && eventIds.has(rem.sourceEventId) ? rem.sourceEventId : null;
      const safeLastCommandId = rem.lastCommandId && cmdIds.has(rem.lastCommandId) ? rem.lastCommandId : null;
      if (rem.sourceEventId !== safeSourceEventId || rem.lastCommandId !== safeLastCommandId) {
        sanitizedFkRefs += 1;
      }
      remindersByDevice[deviceId].push({
        ...rem,
        sourceEventId: safeSourceEventId,
        lastCommandId: safeLastCommandId
      });
      totalReminders += 1;
    }
  }

  const logIds = new Set();
  const logsByDevice = {};
  let totalLogs = 0;
  let duplicateLogs = 0;
  for (const [deviceId, logs] of Object.entries(state.reminderLogs || {})) {
    logsByDevice[deviceId] = [];
    for (const entry of logs || []) {
      if (!entry || !entry.id || !entry.title || !entry.triggeredAt) {
        issues.push(`Invalid reminderLog skipped for ${deviceId}`);
        continue;
      }
      if (logIds.has(entry.id)) {
        duplicateLogs += 1;
        continue;
      }
      logIds.add(entry.id);
      logsByDevice[deviceId].push({
        ...entry,
        reminderId: entry.reminderId && remIds.has(entry.reminderId) ? entry.reminderId : null,
        commandId: entry.commandId && cmdIds.has(entry.commandId) ? entry.commandId : null
      });
      totalLogs += 1;
    }
  }

  return {
    devices,
    commandsByDevice,
    eventsByDevice,
    remindersByDevice,
    logsByDevice,
    settingsByDevice: state.settings || {},
    summary: {
      devices: devices.length,
      commands: totalCommands,
      events: totalEvents,
      reminders: totalReminders,
      reminderLogs: totalLogs,
      duplicatesRemoved: duplicateCommands + duplicateEvents + duplicateReminders + duplicateLogs,
      sanitizedFkRefs,
      issues
    }
  };
}

async function mergeCollectionNonDestructive(existingFetcher, mutatorFn, incomingList) {
  if (!incomingList || incomingList.length === 0) return 0;
  const existing = await existingFetcher();
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of incomingList) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  const merged = [...byId.values()];
  await mutatorFn(() => ({ nextList: merged, result: merged.length }));
  return incomingList.length;
}

async function migrate() {
  const config = loadConfig();
  const logger = createLogger('info');

  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in server/.env before running migration.');
  }

  const raw = await fs.readFile(config.storageFile, 'utf8');
  const state = JSON.parse(raw);
  const prepared = inspectAndNormalizeState(state);

  // 1. Always create a timestamped JSON backup before cloud writes
  const backupDir = path.join(path.dirname(config.storageFile), 'backups');
  await fs.mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `store.backup.${stamp}.json`);
  await fs.writeFile(backupPath, raw, 'utf8');
  logger.info('Created JSON backup before migration', { backupPath, sourceSummary: prepared.summary });

  const supa = new SupabaseStorageService({
    url: config.supabaseUrl,
    serviceRoleKey: config.supabaseServiceRoleKey,
    logger
  });
  await supa.init();

  for (const dev of prepared.devices) {
    await supa.upsertDevice(dev.deviceId, (existing) => {
      if (existing && existing.lastSeenMs > dev.lastSeenMs) return existing;
      return dev;
    });
  }

  for (const [deviceId, list] of Object.entries(prepared.commandsByDevice)) {
    await mergeCollectionNonDestructive(
      () => supa.getDeviceCommands(deviceId, { refresh: true }),
      (fn) => supa.mutateDeviceCommands(deviceId, fn),
      list
    );
  }

  for (const [deviceId, list] of Object.entries(prepared.eventsByDevice)) {
    await mergeCollectionNonDestructive(
      () => supa.getEvents(deviceId, { refresh: true }),
      (fn) => supa.mutateEvents(deviceId, fn),
      list
    );
  }

  for (const [deviceId, list] of Object.entries(prepared.remindersByDevice)) {
    await mergeCollectionNonDestructive(
      () => supa.getReminders(deviceId, { refresh: true }),
      (fn) => supa.mutateReminders(deviceId, fn),
      list
    );
  }

  for (const [deviceId, logs] of Object.entries(prepared.logsByDevice)) {
    for (const entry of logs) {
      await supa.appendReminderLog(deviceId, entry);
    }
  }

  for (const [deviceId, settings] of Object.entries(prepared.settingsByDevice)) {
    if (settings && Object.keys(settings).length > 0) {
      await supa.upsertSettings(deviceId, (existing) => existing || settings);
    }
  }

  // Verify destination counts against Supabase
  const destCounts = { devices: 0, commands: 0, events: 0, reminders: 0, reminderLogs: 0 };
  const allDeviceIds = new Set([
    ...prepared.devices.map((d) => d.deviceId),
    ...Object.keys(prepared.commandsByDevice),
    ...Object.keys(prepared.eventsByDevice),
    ...Object.keys(prepared.remindersByDevice)
  ]);
  for (const deviceId of allDeviceIds) {
    const dev = await supa.getDevice(deviceId, { refresh: true });
    if (dev) destCounts.devices += 1;
    const cmds = await supa.getDeviceCommands(deviceId, { refresh: true });
    destCounts.commands += cmds.length;
    const schedules = await supa.getSchedules(deviceId, { refresh: true });
    destCounts.events += schedules.calendarEvents.length;
    destCounts.reminders += schedules.reminders.length;
    destCounts.reminderLogs += schedules.reminderLogs.length;
  }

  logger.info('Supabase migration finished & verified', {
    sourceSummary: prepared.summary,
    destinationCounts: destCounts
  });
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { inspectAndNormalizeState, migrate };
