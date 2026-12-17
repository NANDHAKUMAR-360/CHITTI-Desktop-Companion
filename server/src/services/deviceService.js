function createDeviceService({ storage, config, logger }) {
  function formatDeviceView(deviceId, record) {
    const now = Date.now();
    if (!record) {
      return {
        deviceId,
        registered: false,
        online: false,
        lastSeenAt: null,
        statusAgeMs: null,
        offlineThresholdMs: config.deviceOfflineThresholdMs,
        pollingIntervalMs: config.pollingIntervalMs,
        status: null
      };
    }

    const statusAgeMs = Math.max(0, now - record.lastSeenMs);
    const online = statusAgeMs <= config.deviceOfflineThresholdMs;

    return {
      deviceId,
      registered: true,
      online,
      lastSeenAt: record.lastSeenAt,
      firstSeenAt: record.firstSeenAt,
      statusAgeMs,
      offlineThresholdMs: config.deviceOfflineThresholdMs,
      pollingIntervalMs: config.pollingIntervalMs,
      heartbeatCount: record.heartbeatCount,
      status: record.status
    };
  }

  async function recordHeartbeat(statusPayload) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const { deviceId, ...fields } = statusPayload;

    const updated = await storage.upsertDevice(deviceId, (existing) => {
      const mergedStatus = {
        ...(existing ? existing.status : {}),
        ...fields
      };
      return {
        deviceId,
        firstSeenAt: existing ? existing.firstSeenAt : nowIso,
        lastSeenAt: nowIso,
        lastSeenMs: nowMs,
        heartbeatCount: (existing ? existing.heartbeatCount : 0) + 1,
        status: mergedStatus
      };
    });

    logger.debug('Device heartbeat recorded', {
      deviceId,
      emotion: updated.status.emotion,
      sleeping: updated.status.sleeping
    });

    return formatDeviceView(deviceId, updated);
  }

  async function getDeviceStatus(deviceId, options = {}) {
    const refresh = options.refresh !== undefined ? Boolean(options.refresh) : true;
    const record = await storage.getDevice(deviceId, { refresh });
    return formatDeviceView(deviceId, record);
  }

  return {
    recordHeartbeat,
    getDeviceStatus
  };
}

module.exports = { createDeviceService };
