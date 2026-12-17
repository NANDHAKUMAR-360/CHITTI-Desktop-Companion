const express = require('express');

function createCalendarRouter({ calendarController, requireDashboardAuth }) {
  const router = express.Router();

  if (requireDashboardAuth) {
    router.use(requireDashboardAuth);
  }

  router.get('/events', calendarController.getEvents);
  router.post('/events', calendarController.createEvent);
  router.put('/events/:id', calendarController.updateEvent);
  router.delete('/events/:id', calendarController.deleteEvent);

  router.get('/reminders', calendarController.getReminders);
  router.post('/reminders', calendarController.createReminder);
  router.put('/reminders/:id', calendarController.updateReminder);
  router.delete('/reminders/:id', calendarController.deleteReminder);

  return router;
}

module.exports = { createCalendarRouter };
