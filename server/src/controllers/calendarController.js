const {
  AppError,
  validateDeviceId,
  validateEventInput,
  validateReminderInput
} = require('../utils/validators');

function createCalendarController({ scheduleService, deviceService, config }) {
  async function getEvents(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const year = req.query.year ? String(req.query.year).trim() : undefined;
      const month = req.query.month ? String(req.query.month).trim() : undefined;
      const q = req.query.q ? String(req.query.q) : undefined;

      const events = await scheduleService.listEvents(deviceId, { year, month, q });
      res.json({ ok: true, deviceId, events });
    } catch (err) {
      next(err);
    }
  }

  async function createEvent(req, res, next) {
    try {
      const parsed = validateEventInput(req.body, config.defaultDeviceId, { partial: false });
      const event = await scheduleService.createEvent(parsed);
      res.status(201).json({ ok: true, event });
    } catch (err) {
      next(err);
    }
  }

  async function updateEvent(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId || req.body?.deviceId, config.defaultDeviceId);
      const eventId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!eventId) throw new AppError(400, 'VALIDATION_ERROR', 'Event ID is required');
      const patch = validateEventInput(req.body, deviceId, { partial: true });
      const event = await scheduleService.updateEvent(deviceId, eventId, patch);
      res.json({ ok: true, event });
    } catch (err) {
      next(err);
    }
  }

  async function deleteEvent(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const eventId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!eventId) throw new AppError(400, 'VALIDATION_ERROR', 'Event ID is required');
      const removed = await scheduleService.deleteEvent(deviceId, eventId);
      res.json({ ok: true, deletedId: removed.id });
    } catch (err) {
      next(err);
    }
  }

  async function getReminders(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const reminders = await scheduleService.listReminders(deviceId);
      const device = await deviceService.getDeviceStatus(deviceId);
      res.json({
        ok: true,
        deviceId,
        timezone: config.defaultTimezone,
        deviceOnline: device.online,
        reminders
      });
    } catch (err) {
      next(err);
    }
  }

  async function createReminder(req, res, next) {
    try {
      const parsed = validateReminderInput(req.body, config.defaultDeviceId, config.defaultTimezone, { partial: false });
      const reminder = await scheduleService.createReminder(parsed);
      res.status(201).json({ ok: true, reminder });
    } catch (err) {
      next(err);
    }
  }

  async function updateReminder(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId || req.body?.deviceId, config.defaultDeviceId);
      const reminderId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!reminderId) throw new AppError(400, 'VALIDATION_ERROR', 'Reminder ID is required');
      const patch = validateReminderInput(req.body, deviceId, config.defaultTimezone, { partial: true });
      const reminder = await scheduleService.updateReminder(deviceId, reminderId, patch);
      res.json({ ok: true, reminder });
    } catch (err) {
      next(err);
    }
  }

  async function deleteReminder(req, res, next) {
    try {
      const deviceId = validateDeviceId(req.query.deviceId, config.defaultDeviceId);
      const reminderId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!reminderId) throw new AppError(400, 'VALIDATION_ERROR', 'Reminder ID is required');
      const removed = await scheduleService.deleteReminder(deviceId, reminderId);
      res.json({ ok: true, deletedId: removed.id });
    } catch (err) {
      next(err);
    }
  }

  return {
    getEvents,
    createEvent,
    updateEvent,
    deleteEvent,
    getReminders,
    createReminder,
    updateReminder,
    deleteReminder
  };
}

module.exports = { createCalendarController };
