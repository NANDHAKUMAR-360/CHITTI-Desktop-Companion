const express = require('express');

function createReminderRouter({ reminderController, requireDashboardAuth }) {
  const router = express.Router();

  if (requireDashboardAuth) {
    router.use(requireDashboardAuth);
  }

  router.get('/queue', reminderController.getQueue);
  router.get('/active', reminderController.getActive);
  router.post('/dismiss-batch', reminderController.dismissBatch);
  router.post('/:id/dismiss', reminderController.dismissSingle);
  router.post('/:id/snooze', reminderController.snooze);
  router.post('/:id/expire', reminderController.expire);

  return router;
}

module.exports = { createReminderRouter };
