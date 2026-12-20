const express = require('express');

function createHydrationRouter({ hydrationController, requireDashboardAuth }) {
  const router = express.Router();

  if (requireDashboardAuth) {
    router.use(requireDashboardAuth);
  }

  router.get('/', hydrationController.getHydration);
  router.get('/status', hydrationController.getStatus);
  router.patch('/config', hydrationController.updateConfig);
  router.post('/intake', hydrationController.recordIntake);

  return router;
}

module.exports = { createHydrationRouter };
