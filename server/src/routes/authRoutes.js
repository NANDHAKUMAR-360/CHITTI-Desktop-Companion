const express = require('express');

function createAuthRouter({ authController }) {
  const router = express.Router();

  router.get('/session', authController.getSession);
  router.post('/login', authController.login);
  router.post('/logout', authController.logout);

  return router;
}

module.exports = { createAuthRouter };
