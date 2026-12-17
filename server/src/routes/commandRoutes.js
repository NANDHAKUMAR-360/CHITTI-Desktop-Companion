const express = require('express');

function createCommandRouter({ commandController, requireDashboardAuth }) {
  const router = express.Router();

  if (requireDashboardAuth) {
    router.use(requireDashboardAuth);
  }

  router.post('/', commandController.createGeneric);
  router.post('/emotion', commandController.createEmotion);
  router.post('/display', commandController.createDisplay);
  router.post('/wake', commandController.createWake);
  router.post('/sleep', commandController.createSleep);
  router.get('/pending', commandController.getPending);
  router.post('/ack', commandController.acknowledge);

  return router;
}

module.exports = { createCommandRouter };
