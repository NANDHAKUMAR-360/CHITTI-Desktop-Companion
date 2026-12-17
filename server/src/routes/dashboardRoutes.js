const express = require('express');

function createDashboardRouter({ dashboardController, requireDashboardAuth }) {
  const router = express.Router();

  router.use(requireDashboardAuth);

  router.get('/status', dashboardController.getStatus);
  router.get('/commands', dashboardController.getCommands);
  router.get('/commands/:id', dashboardController.getCommandById);

  return router;
}

module.exports = { createDashboardRouter };
