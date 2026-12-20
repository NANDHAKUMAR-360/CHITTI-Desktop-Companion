import { apiRequest } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchCalendarEvents({ deviceId = DEFAULT_DEVICE_ID, year, month, q } = {}) {
  const params = new URLSearchParams({ deviceId });
  if (year) params.set('year', String(year));
  if (month) params.set('month', String(month));
  if (q) params.set('q', q);
  return apiRequest(`/api/calendar/events?${params.toString()}`, { timeoutMs: 15000 });
}

export async function createCalendarEvent(eventData) {
  return apiRequest('/api/calendar/events', {
    method: 'POST',
    timeoutMs: 15000,
    body: { deviceId: DEFAULT_DEVICE_ID, ...eventData }
  });
}

export async function updateCalendarEvent(eventId, patch) {
  return apiRequest(`/api/calendar/events/${encodeURIComponent(eventId)}?deviceId=${encodeURIComponent(DEFAULT_DEVICE_ID)}`, {
    method: 'PUT',
    timeoutMs: 15000,
    body: patch
  });
}

export async function deleteCalendarEvent(eventId) {
  return apiRequest(`/api/calendar/events/${encodeURIComponent(eventId)}?deviceId=${encodeURIComponent(DEFAULT_DEVICE_ID)}`, {
    method: 'DELETE',
    timeoutMs: 15000
  });
}

export async function fetchReminders(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/calendar/reminders?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 15000 });
}

export async function createReminder(reminderData) {
  return apiRequest('/api/calendar/reminders', {
    method: 'POST',
    timeoutMs: 15000,
    body: { deviceId: DEFAULT_DEVICE_ID, ...reminderData }
  });
}

export async function updateReminder(reminderId, patch) {
  return apiRequest(`/api/calendar/reminders/${encodeURIComponent(reminderId)}?deviceId=${encodeURIComponent(DEFAULT_DEVICE_ID)}`, {
    method: 'PUT',
    timeoutMs: 15000,
    body: patch
  });
}

export async function deleteReminder(reminderId) {
  return apiRequest(`/api/calendar/reminders/${encodeURIComponent(reminderId)}?deviceId=${encodeURIComponent(DEFAULT_DEVICE_ID)}`, {
    method: 'DELETE',
    timeoutMs: 15000
  });
}
