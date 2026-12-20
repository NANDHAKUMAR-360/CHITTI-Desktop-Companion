const crypto = require('crypto');

function createCommandService({ storage, config, logger }) {
  function toClientCommand(cmd) {
    return {
      id: cmd.id,
      deviceId: cmd.deviceId,
      type: cmd.type,
      payload: cmd.payload,
      status: cmd.status,
      createdAt: cmd.createdAt,
      deliveredAt: cmd.deliveredAt,
      acknowledgedAt: cmd.acknowledgedAt,
      deliveryCount: cmd.deliveryCount
    };
  }

  function toDeviceCommand(cmd) {
    return {
      id: cmd.id,
      type: cmd.type,
      payload: cmd.payload
    };
  }

  function pruneHistory(list) {
    const active = list.filter((c) => c.status !== 'ACKNOWLEDGED');
    const acked = list.filter((c) => c.status === 'ACKNOWLEDGED');
    const maxAcked = Math.max(0, config.maxCommandHistory - active.length);
    const keptAcked = acked.slice(-maxAcked);
    return [...keptAcked, ...active];
  }

  async function createCommand({ deviceId, type, payload }) {
    const nowIso = new Date().toISOString();
    const command = {
      id: crypto.randomUUID(),
      deviceId,
      type,
      payload,
      status: 'PENDING',
      createdAt: nowIso,
      deliveredAt: null,
      acknowledgedAt: null,
      deliveryCount: 0
    };

    if (typeof storage.insertDeviceCommand === 'function') {
      await storage.insertDeviceCommand(deviceId, command, pruneHistory);
    } else {
      await storage.mutateDeviceCommands(deviceId, (list) => {
        list.push(command);
        return {
          nextList: pruneHistory(list),
          result: command
        };
      });
    }

    logger.info('Command queued', {
      commandId: command.id,
      deviceId,
      type
    });

    return toClientCommand(command);
  }

  async function getPendingCommands(deviceId, { markDelivered = false, deviceFormat = false, refresh = false } = {}) {
    if (!markDelivered) {
      const list = await storage.getDeviceCommands(deviceId, { refresh });
      const unacked = list.filter((c) => c.status !== 'ACKNOWLEDGED');
      return unacked.map(deviceFormat ? toDeviceCommand : toClientCommand);
    }

    // Fast path: avoid unnecessary transaction/Supabase flush on idle sync polls
    const currentList = await storage.getDeviceCommands(deviceId, { refresh });
    if (!currentList.some((c) => c.status !== 'ACKNOWLEDGED')) {
      return [];
    }

    const nowIso = new Date().toISOString();
    const delivered = await storage.mutateDeviceCommands(deviceId, (list) => {
      const unacked = [];
      const nextList = list.map((cmd) => {
        if (cmd.status === 'ACKNOWLEDGED') return cmd;
        const updated = {
          ...cmd,
          status: 'DELIVERED',
          deliveredAt: cmd.deliveredAt || nowIso,
          deliveryCount: (cmd.deliveryCount || 0) + 1
        };
        unacked.push(updated);
        return updated;
      });
      return { nextList, result: unacked };
    });

    if (delivered.length > 0) {
      logger.debug('Commands delivered to device', {
        deviceId,
        count: delivered.length
      });
    }

    return delivered.map(deviceFormat ? toDeviceCommand : toClientCommand);
  }

  async function acknowledgeCommands(deviceId, commandIds) {
    if (!commandIds || commandIds.length === 0) {
      return {
        acknowledged: [],
        alreadyAcknowledged: [],
        notFound: []
      };
    }

    const uniqueIds = [...new Set(commandIds)];
    const nowIso = new Date().toISOString();

    const summary = typeof storage.acknowledgeDeviceCommands === 'function'
      ? await storage.acknowledgeDeviceCommands(deviceId, uniqueIds, nowIso)
      : await storage.mutateDeviceCommands(deviceId, (list) => {
          const idMap = new Map(list.map((cmd, idx) => [cmd.id, idx]));
          const acknowledged = [];
          const alreadyAcknowledged = [];
          const notFound = [];

          for (const id of uniqueIds) {
            if (!idMap.has(id)) {
              notFound.push(id);
              continue;
            }
            const idx = idMap.get(id);
            const existing = list[idx];
            if (existing.status === 'ACKNOWLEDGED') {
              alreadyAcknowledged.push(id);
              continue;
            }
            list[idx] = {
              ...existing,
              status: 'ACKNOWLEDGED',
              acknowledgedAt: nowIso
            };
            acknowledged.push(id);
          }

          return {
            nextList: pruneHistory(list),
            result: { acknowledged, alreadyAcknowledged, notFound }
          };
        });

    if (summary.acknowledged.length > 0 || summary.alreadyAcknowledged.length > 0) {
      logger.info('Command acknowledgements processed', {
        deviceId,
        acknowledgedCount: summary.acknowledged.length,
        duplicateCount: summary.alreadyAcknowledged.length,
        notFoundCount: summary.notFound.length
      });
    }

    return summary;
  }

  async function getRecentCommands(deviceId, limit = 25, { refresh = false } = {}) {
    const list = await storage.getDeviceCommands(deviceId, { refresh });
    return list.slice(-limit).reverse().map(toClientCommand);
  }

  async function getCommandById(deviceId, commandId, { refresh = false } = {}) {
    if (typeof storage.getDeviceCommandById === 'function') {
      const found = await storage.getDeviceCommandById(deviceId, commandId, { refresh });
      return found ? toClientCommand(found) : null;
    }
    const list = await storage.getDeviceCommands(deviceId, { refresh });
    const found = list.find((c) => c.id === commandId);
    return found ? toClientCommand(found) : null;
  }

  return {
    createCommand,
    getPendingCommands,
    getRecentCommands,
    getCommandById,
    acknowledgeCommands
  };
}

module.exports = { createCommandService };
