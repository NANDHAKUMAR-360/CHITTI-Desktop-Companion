const express = require('express');

function createDeviceRouter({ deviceController, requireDeviceAuth }) {
  const router = express.Router();

  router.use(requireDeviceAuth);

  router.post('/heartbeat', deviceController.heartbeat);
  router.post('/sync', deviceController.sync);
  router.get('/status', deviceController.getStatus);
  router.post('/ack', deviceController.acknowledge);
  router.post('/reminders/dismiss', deviceController.dismissRemindersBatch);
  router.post('/reminders/:id/dismiss', deviceController.dismissReminder);

  return router;
}

module.exports = { createDeviceRouter };
