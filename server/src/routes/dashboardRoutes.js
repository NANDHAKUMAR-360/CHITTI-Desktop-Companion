const express = require('express');

function createDashboardRouter({ dashboardController, requireDashboardAuth }) {
  const router = express.Router();

  router.use(requireDashboardAuth);

  router.get('/status', dashboardController.getStatus);
  router.get('/commands', dashboardController.getCommands);
  router.get('/commands/:id', dashboardController.getCommandById);
  if (dashboardController.getSettings) {
    router.get('/settings', dashboardController.getSettings);
  }
  if (dashboardController.updateSettings) {
    router.put('/settings', dashboardController.updateSettings);
  }

  return router;
}

module.exports = { createDashboardRouter };
