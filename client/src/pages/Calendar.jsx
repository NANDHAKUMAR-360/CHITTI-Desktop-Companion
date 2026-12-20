import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import { useChitti } from '../context/ChittiContext';
import {
  ANIMATION_PRESETS,
  defaultAnimPresetForCategory,
  getFirmwareOccasionsForDate
} from '../utils/constants';
import {
  createCalendarEvent,
  createReminder,
  deleteCalendarEvent,
  deleteReminder,
  fetchCalendarEvents,
  fetchReminders,
  updateCalendarEvent,
  updateReminder
} from '../services/calendarService';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const EVENT_TYPES = [
  { id: 'BIRTHDAY', label: 'Birthday', dot: 'bg-pink-400' },
  { id: 'WEDDING', label: 'Wedding', dot: 'bg-rose-400' },
  { id: 'ANNIVERSARY', label: 'Anniversary', dot: 'bg-rose-400' },
  { id: 'FESTIVAL', label: 'Festival', dot: 'bg-amber-400' },
  { id: 'SPECIAL_OCCASION', label: 'Special Occasion', dot: 'bg-[#8b9dff]' },
  { id: 'ALARM', label: 'Smart Alarm', dot: 'bg-orange-400' },
  { id: 'PERSONAL', label: 'Personal Event', dot: 'bg-emerald-400' },
  { id: 'CUSTOM', label: 'Custom Event', dot: 'bg-sky-400' }
];

const REMINDER_CATEGORIES = [
  { id: 'CUSTOM', label: 'General Reminder' },
  { id: 'ALARM', label: 'Smart Alarm' },
  { id: 'BIRTHDAY', label: 'Birthday' },
  { id: 'WEDDING', label: 'Wedding / Anniversary' },
  { id: 'FESTIVAL', label: 'Festival' },
  { id: 'OCCASION', label: 'Special Occasion' },
  { id: 'WATER', label: 'Water Reminder' }
];

const REMINDER_TYPES = [
  { id: 'ONE_TIME', label: 'One-Time' },
  { id: 'HOURLY', label: 'Hourly Recurring' },
  { id: 'DAILY', label: 'Daily Recurring' },
  { id: 'WEEKLY', label: 'Weekly Recurring' },
  { id: 'MONTHLY', label: 'Monthly Recurring' },
  { id: 'YEARLY_BIRTHDAY', label: 'Yearly Recurrence' },
  { id: 'CUSTOM', label: 'Custom Interval' }
];

function animPresetLabel(presetId) {
  return ANIMATION_PRESETS.find((p) => p.id === presetId)?.label || presetId || 'Default';
}

function getTodayIST() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return fmt.format(new Date());
}

function SyncStatusPill({ status }) {
  const map = {
    ACKNOWLEDGED: { label: 'Transport: Acknowledged', cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300' },
    DELIVERED: { label: 'Transport: Delivered', cls: 'border-[#8b9dff]/40 bg-[#8b9dff]/15 text-[#b9c5ff]' },
    RETRYING: { label: 'Transport: Retrying', cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200' },
    QUEUED: { label: 'Transport: Queued for ESP32', cls: 'border-sky-500/35 bg-sky-500/12 text-sky-300' },
    PENDING: { label: 'Transport: Pending', cls: 'border-sky-500/35 bg-sky-500/12 text-sky-300' },
    WAITING_FOR_DEVICE: { label: 'Waiting for device sync', cls: 'border-sky-500/35 bg-sky-500/12 text-sky-300' },
    FAILED: { label: 'Transport: Delivery failed', cls: 'border-rose-500/45 bg-rose-500/15 text-rose-300' },
    EXPIRED: { label: 'Reminder expired', cls: 'border-slate-600 bg-slate-800/80 text-slate-300' },
    SAVED_ONLY: { label: 'Saved to backend', cls: 'border-slate-700 bg-slate-900 text-slate-300' },
    DEVICE_OFFLINE: { label: 'Saved • Device offline', cls: 'border-amber-500/35 bg-amber-500/10 text-amber-300' }
  };
  const cfg = map[status] || map.SAVED_ONLY;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

function UserLifecyclePill({ userStatus }) {
  const map = {
    DISPLAYED: { label: 'Showing on OLED', cls: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200' },
    QUEUED: { label: 'Queued on OLED', cls: 'border-sky-500/35 bg-sky-500/12 text-sky-300' },
    SNOOZED: { label: 'Snoozed', cls: 'border-amber-500/35 bg-amber-500/15 text-amber-200' },
    DISMISSED_TOUCH: { label: 'Dismissed via Touch', cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300' },
    DISMISSED_DASHBOARD: { label: 'Dismissed on Dashboard', cls: 'border-slate-600 bg-slate-800 text-slate-200' },
    DISMISSED_AUTO_EXPIRED: { label: 'Auto-expired', cls: 'border-slate-700 bg-slate-900 text-slate-400' },
    EXPIRED: { label: 'Expired (unseen)', cls: 'border-slate-700 bg-slate-900 text-slate-400' }
  };
  const cfg = map[userStatus];
  if (!cfg) return null;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

function eventMatchesDate(ev, dateStr) {
  if (!ev || !ev.date || !dateStr) return false;
  if (ev.date === dateStr) return true;
  if (dateStr < ev.date) return false;
  if (ev.repeat === 'DAILY') return true;
  if (ev.repeat === 'YEARLY') {
    if (ev.date.slice(5) === dateStr.slice(5)) return true;
    if (ev.date.slice(5) === '02-29' && dateStr.slice(5) === '02-28') {
      const y = Number.parseInt(dateStr.slice(0, 4), 10);
      const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      return !isLeap;
    }
    return false;
  }
  if (ev.repeat === 'WEEKLY') {
    const [y1, m1, d1] = ev.date.split('-').map(Number);
    const [y2, m2, d2] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y1, m1 - 1, d1)).getUTCDay() === new Date(Date.UTC(y2, m2 - 1, d2)).getUTCDay();
  }
  return false;
}

export default function Calendar() {
  const {
    authState,
    backendOnline,
    healthInfo,
    confirmedStatus,
    hydration,
    saveHydrationConfig,
    dismissReminderFromDashboard,
    snoozeReminderFromDashboard,
    notify,
    triggerPage,
    triggerWaterLog
  } = useChitti();

  const todayIst = useMemo(() => getTodayIST(), []);
  const initialYear = todayIst.startsWith('2027') ? 2027 : 2026;
  const initialMonth = todayIst.startsWith('2026') || todayIst.startsWith('2027')
    ? Number.parseInt(todayIst.slice(5, 7), 10)
    : 12;

  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState(
    todayIst.startsWith('2026') || todayIst.startsWith('2027') ? todayIst : '2026-12-17'
  );
  const [activeTab, setActiveTab] = useState('calendar'); // calendar | reminders | water
  const [searchQuery, setSearchQuery] = useState('');

  const [events, setEvents] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hydrationSaving, setHydrationSaving] = useState(false);
  const [hydrationDraft, setHydrationDraft] = useState({
    waterGoal: 8,
    waterIntervalMinutes: 60,
    waterStartHour: 9,
    waterEndHour: 21,
    waterReminderEnabled: true,
    persistentUntilTouch: true
  });

  useEffect(() => {
    if (hydration?.config) {
      setHydrationDraft({
        waterGoal: hydration.config.waterGoal ?? 8,
        waterIntervalMinutes: hydration.config.waterIntervalMinutes ?? 60,
        waterStartHour: hydration.config.waterStartHour ?? 9,
        waterEndHour: hydration.config.waterEndHour ?? 21,
        waterReminderEnabled: hydration.config.waterReminderEnabled !== undefined ? Boolean(hydration.config.waterReminderEnabled) : true,
        persistentUntilTouch: hydration.config.persistentUntilTouch !== undefined ? Boolean(hydration.config.persistentUntilTouch) : true
      });
    }
  }, [hydration?.config]);

  async function handleSaveHydrationSettings(e) {
    e.preventDefault();
    if (hydrationSaving) return;
    setHydrationSaving(true);
    try {
      await saveHydrationConfig({
        waterGoal: Number(hydrationDraft.waterGoal),
        waterIntervalMinutes: Number(hydrationDraft.waterIntervalMinutes),
        waterStartHour: Number(hydrationDraft.waterStartHour),
        waterEndHour: Number(hydrationDraft.waterEndHour),
        waterReminderEnabled: Boolean(hydrationDraft.waterReminderEnabled),
        persistentUntilTouch: Boolean(hydrationDraft.persistentUntilTouch)
      });
    } catch (err) {
      notify('error', 'Hydration Save Failed', err.message);
    } finally {
      setHydrationSaving(false);
    }
  }

  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: 'event' | 'reminder', item }
  const [eventForm, setEventForm] = useState({
    title: '',
    type: 'PERSONAL',
    date: selectedDate,
    time: '09:00',
    description: '',
    personName: '',
    repeat: 'NONE',
    reminderEnabled: true,
    reminderMinutesBefore: 0,
    animationPreset: 'REMINDER_CARD',
    isAlarm: false
  });

  const [showReminderModal, setShowReminderModal] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);
  const [reminderForm, setReminderForm] = useState({
    title: '',
    message: '',
    type: 'DAILY',
    reminderCategory: 'CUSTOM',
    animationPreset: 'REMINDER_CARD',
    isAlarm: false,
    startDate: selectedDate,
    startTime: '09:00',
    endDate: '',
    repeatIntervalHours: 2,
    repeatDaysOfWeek: [1, 3, 5],
    enabled: true,
    timezone: 'Asia/Kolkata'
  });

  const canUseBackend = backendOnline && (!authState.authRequired || authState.authenticated);

  const loadScheduleData = useCallback(async () => {
    if (!canUseBackend) return;
    setLoading(true);
    try {
      const [evRes, remRes] = await Promise.all([
        fetchCalendarEvents(),
        fetchReminders()
      ]);
      setEvents(evRes.events || []);
      setReminders(remRes.reminders || []);
    } catch (err) {
      notify('error', 'Calendar Load Failed', err.message);
    } finally {
      setLoading(false);
    }
  }, [canUseBackend, notify]);

  useEffect(() => {
    loadScheduleData();
  }, [loadScheduleData]);

  useEffect(() => {
    if (!showEventModal && !showReminderModal && !deleteTarget) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setShowEventModal(false);
        setShowReminderModal(false);
        setDeleteTarget(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showEventModal, showReminderModal, deleteTarget]);

  // Build 42-cell month grid
  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const cells = [];

    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push({ empty: true, key: `pre-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateStr = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const fwOcc = getFirmwareOccasionsForDate(viewYear, viewMonth, d);
      const dayEvents = events.filter((ev) => eventMatchesDate(ev, dateStr));
      cells.push({
        empty: false,
        day: d,
        dateStr,
        fwOcc,
        dayEvents,
        isToday: dateStr === todayIst,
        isSelected: dateStr === selectedDate
      });
    }
    return cells;
  }, [events, selectedDate, todayIst, viewMonth, viewYear]);

  const selectedDayDetails = useMemo(() => {
    const [sy, sm, sd] = selectedDate.split('-').map(Number);
    const fwOcc = getFirmwareOccasionsForDate(sy, sm, sd);
    const dayEvents = events.filter((ev) => eventMatchesDate(ev, selectedDate));
    return { fwOcc, dayEvents };
  }, [events, selectedDate]);

  const filteredUpcomingEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events
      .filter((ev) => {
        if (!q) return ev.date >= todayIst || ev.repeat !== 'NONE';
        return (
          ev.title.toLowerCase().includes(q) ||
          (ev.personName && ev.personName.toLowerCase().includes(q)) ||
          (ev.description && ev.description.toLowerCase().includes(q)) ||
          ev.type.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [events, searchQuery, todayIst]);

  function handlePrevMonth() {
    if (viewMonth === 1) {
      if (viewYear > 2026) {
        setViewYear((y) => y - 1);
        setViewMonth(12);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 12) {
      if (viewYear < 2028) {
        setViewYear((y) => y + 1);
        setViewMonth(1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    if (todayIst.startsWith('2026') || todayIst.startsWith('2027') || todayIst.startsWith('2028')) {
      setViewYear(Number.parseInt(todayIst.slice(0, 4), 10));
      setViewMonth(Number.parseInt(todayIst.slice(5, 7), 10));
      setSelectedDate(todayIst);
    } else {
      setViewYear(2026);
      setViewMonth(12);
      setSelectedDate('2026-12-17');
    }
  }

  function openNewEventModal(dateOverride) {
    setEditingEvent(null);
    setEventForm({
      title: '',
      type: 'PERSONAL',
      date: dateOverride || selectedDate,
      time: '09:00',
      description: '',
      personName: '',
      repeat: 'NONE',
      reminderEnabled: true,
      reminderMinutesBefore: 0,
      animationPreset: 'REMINDER_CARD',
      isAlarm: false
    });
    setShowEventModal(true);
  }

  function openNewAlarmModal() {
    setEditingReminder(null);
    setReminderForm({
      title: '',
      message: '',
      type: 'ONE_TIME',
      reminderCategory: 'ALARM',
      animationPreset: 'ALARM_PULSE',
      isAlarm: true,
      startDate: todayIst || selectedDate,
      startTime: '15:00',
      endDate: '',
      repeatIntervalHours: 1,
      repeatDaysOfWeek: [],
      enabled: true,
      timezone: 'Asia/Kolkata'
    });
    setShowReminderModal(true);
  }

  function openEditEventModal(ev) {
    const isAl = Boolean(ev.isAlarm || ev.type === 'ALARM');
    setEditingEvent(ev);
    setEventForm({
      title: ev.title,
      type: ev.type,
      date: ev.date,
      time: ev.time || '09:00',
      description: ev.description || '',
      personName: ev.personName || '',
      repeat: ev.repeat || 'NONE',
      reminderEnabled: Boolean(ev.reminderEnabled),
      reminderMinutesBefore: ev.reminderMinutesBefore || 0,
      animationPreset: ev.animationPreset || defaultAnimPresetForCategory(isAl ? 'ALARM' : ev.type),
      isAlarm: isAl
    });
    setShowEventModal(true);
  }

  async function handleSaveEvent(e) {
    e.preventDefault();
    if (!canUseBackend) {
      notify('error', 'Backend Locked', 'Unlock the dashboard first to persist events in backend.');
      return;
    }
    try {
      const payload = {
        ...eventForm,
        isAlarm: Boolean(eventForm.isAlarm || eventForm.type === 'ALARM')
      };
      if (editingEvent) {
        await updateCalendarEvent(editingEvent.id, payload);
        notify('success', 'Event Updated', `"${eventForm.title}" saved to backend.`);
      } else {
        await createCalendarEvent(payload);
        notify('success', 'Event Created', `"${eventForm.title}" saved to backend.`);
      }
      setShowEventModal(false);
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Event Save Failed', err.message);
    }
  }

  function handleDeleteEvent(ev) {
    setDeleteTarget({ kind: 'event', item: ev });
  }

  async function confirmDeleteTarget() {
    if (!deleteTarget) return;
    const { kind, item } = deleteTarget;
    try {
      if (kind === 'event') {
        await deleteCalendarEvent(item.id);
        notify('info', 'Event Deleted', `"${item.title}" removed.`);
      } else {
        await deleteReminder(item.id);
        notify('info', 'Reminder Deleted', `"${item.title}" removed.`);
      }
      setDeleteTarget(null);
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Delete Failed', err.message);
    }
  }

  function openNewReminderModal() {
    setEditingReminder(null);
    setReminderForm({
      title: '',
      message: '',
      type: 'DAILY',
      reminderCategory: 'CUSTOM',
      animationPreset: 'REMINDER_CARD',
      isAlarm: false,
      startDate: selectedDate,
      startTime: '09:00',
      endDate: '',
      repeatIntervalHours: 2,
      repeatDaysOfWeek: [1, 3, 5],
      enabled: true,
      timezone: 'Asia/Kolkata'
    });
    setShowReminderModal(true);
  }

  function openEditReminderModal(rem) {
    const cat = rem.reminderCategory || (rem.isAlarm ? 'ALARM' : 'CUSTOM');
    const isAl = Boolean(rem.isAlarm || cat === 'ALARM');
    setEditingReminder(rem);
    setReminderForm({
      title: rem.title,
      message: rem.message,
      type: rem.type,
      reminderCategory: cat,
      animationPreset: rem.animationPreset || defaultAnimPresetForCategory(cat),
      isAlarm: isAl,
      startDate: rem.startDate,
      startTime: rem.startTime || '09:00',
      endDate: rem.endDate || '',
      repeatIntervalHours: rem.repeatIntervalHours || 2,
      repeatDaysOfWeek: rem.repeatDaysOfWeek || [1, 3, 5],
      enabled: Boolean(rem.enabled),
      timezone: rem.timezone || 'Asia/Kolkata'
    });
    setShowReminderModal(true);
  }

  async function handleSaveReminder(e) {
    e.preventDefault();
    if (!canUseBackend) {
      notify('error', 'Backend Locked', 'Unlock the dashboard first to persist reminders.');
      return;
    }
    try {
      const isAl = Boolean(reminderForm.isAlarm || reminderForm.reminderCategory === 'ALARM');
      const payload = {
        ...reminderForm,
        isAlarm: isAl,
        priority: isAl ? 4 : (reminderForm.reminderCategory === 'BIRTHDAY' ? 3 : 2),
        endDate: reminderForm.endDate ? reminderForm.endDate : null,
        repeatIntervalHours: Number(reminderForm.repeatIntervalHours)
      };
      if (editingReminder) {
        await updateReminder(editingReminder.id, payload);
        notify('success', isAl ? 'Alarm Updated' : 'Reminder Updated', `"${payload.title}" saved (${payload.timezone}).`);
      } else {
        await createReminder(payload);
        notify('success', isAl ? 'Alarm Scheduled' : 'Reminder Scheduled', `"${payload.title}" persisted in backend.`);
      }
      setShowReminderModal(false);
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Reminder Error', err.message);
    }
  }

  async function handleToggleReminder(rem) {
    try {
      await updateReminder(rem.id, { enabled: !rem.enabled });
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Toggle Failed', err.message);
    }
  }

  function handleDeleteReminder(rem) {
    setDeleteTarget({ kind: 'reminder', item: rem });
  }

  const alarmItems = useMemo(
    () => reminders.filter((r) => Boolean(r.isAlarm || r.reminderCategory === 'ALARM')),
    [reminders]
  );
  const nonAlarmReminders = useMemo(
    () => reminders.filter((r) => !(r.isAlarm || r.reminderCategory === 'ALARM')),
    [reminders]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
            Calendar, Alarms &amp; Reminders
          </h2>
          <p className="text-xs text-slate-400">
            Persistent occasions, smart alarms, and <span className="text-[#a8b6ff]">Asia/Kolkata</span> schedules synced to CHITTI OLED
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openNewAlarmModal}
            disabled={!canUseBackend}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-45"
          >
            <AlarmClock className="h-3.5 w-3.5" aria-hidden="true" /> Set Alarm
          </button>
          <button
            type="button"
            onClick={() => openNewEventModal()}
            disabled={!canUseBackend}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New Event
          </button>
          <button
            type="button"
            onClick={openNewReminderModal}
            disabled={!canUseBackend}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#8b9dff]/40 bg-[#121c3b] px-3.5 py-2 text-xs font-semibold text-[#c7d1ff] hover:text-white disabled:opacity-45"
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" /> New Reminder
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'calendar', label: 'Calendar (2026–2028)', icon: CalendarDays },
          { id: 'alarms', label: `Alarms (${alarmItems.length})`, icon: AlarmClock },
          { id: 'reminders', label: `Reminders (${nonAlarmReminders.length})`, icon: Bell },
          { id: 'water', label: 'Hydration Schedule', icon: Droplets }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-medium transition ${
                active
                  ? 'chitti-glow-ring border-[#8b9dff]/55 bg-[#141f42] text-white'
                  : 'border-slate-800 bg-[#070c1a] text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 text-[#8b9dff]" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'calendar' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {/* Monthly Grid */}
          <section className="chitti-glass rounded-3xl p-4 sm:p-5 xl:col-span-2">
            {/* Toolbar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  disabled={viewYear === 2026 && viewMonth === 1}
                  className="rounded-xl border border-slate-800 bg-[#070c1a] p-2 text-slate-300 hover:border-[#8b9dff]/40 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="min-w-[140px] text-center text-sm font-bold text-white">
                  {MONTHS[viewMonth - 1]} {viewYear}
                </div>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  disabled={viewYear === 2028 && viewMonth === 12}
                  className="rounded-xl border border-slate-800 bg-[#070c1a] p-2 text-slate-300 hover:border-[#8b9dff]/40 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-slate-800 bg-[#070c1a] p-0.5 text-xs">
                  {[2026, 2027, 2028].map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setViewYear(yr)}
                      className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                        viewYear === yr ? 'bg-[#5e72eb] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="rounded-xl border border-slate-800 bg-[#070c1a] px-3 py-1.5 text-xs font-medium text-[#b9c5ff] hover:border-[#8b9dff]/40"
                >
                  Today
                </button>
              </div>
            </div>

            {/* Weekday Header */}
            <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500 sm:text-[11px]">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1">{w}</div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {calendarCells.map((cell) => {
                if (cell.empty) {
                  return <div key={cell.key} className="h-14 rounded-xl bg-[#050811]/40 sm:h-20" />;
                }
                const hasItems = cell.fwOcc.length > 0 || cell.dayEvents.length > 0;
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    aria-label={`Select date ${cell.dateStr}`}
                    aria-pressed={cell.isSelected}
                    onClick={() => setSelectedDate(cell.dateStr)}
                    className={`flex h-14 flex-col items-center justify-between rounded-xl border p-1 text-left transition sm:h-20 sm:items-start sm:p-2 ${
                      cell.isSelected
                        ? 'chitti-glow-ring border-[#8b9dff] bg-[#141f42]'
                        : cell.isToday
                          ? 'border-emerald-400/50 bg-emerald-500/10'
                          : 'border-slate-800/80 bg-[#070c1a]/75 hover:border-[#8b9dff]/35 hover:bg-[#0d152d]/80'
                    }`}
                  >
                    <span className={`tabular-nums text-xs font-semibold ${cell.isToday ? 'text-emerald-300' : 'text-white'}`}>
                      {cell.day}
                    </span>

                    {hasItems && (
                      <div className="w-full space-y-0.5 overflow-hidden">
                        <div className="hidden space-y-0.5 sm:block">
                          {cell.dayEvents.slice(0, 1).map((ev) => (
                            <div
                              key={ev.id}
                              className="truncate rounded bg-[#5e72eb]/35 px-1 text-[9px] font-medium text-[#dce4ff]"
                            >
                              {ev.title}
                            </div>
                          ))}
                          {cell.fwOcc.slice(0, cell.dayEvents.length > 0 ? 0 : 1).map((occ) => (
                            <div
                              key={occ}
                              className="truncate rounded bg-amber-500/20 px-1 text-[9px] text-amber-200"
                            >
                              {occ}
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-center gap-1 sm:justify-start">
                          {cell.dayEvents.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-[#8b9dff]" />}
                          {cell.fwOcc.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Panel: Selected Date + Search & Upcoming */}
          <div className="space-y-5">
            <section className="chitti-glass rounded-3xl p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">Selected Date</div>
                  <h3 className="text-sm font-bold text-white">{selectedDate}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => openNewEventModal(selectedDate)}
                  disabled={!canUseBackend}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#8b9dff]/40 bg-[#121c3b] px-2.5 py-1.5 text-xs font-medium text-[#b9c5ff] hover:text-white disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>

              {loading && events.length === 0 ? (
                <div className="space-y-2">
                  <div className="h-14 animate-pulse rounded-2xl bg-slate-800/70" />
                  <div className="h-14 animate-pulse rounded-2xl bg-slate-800/50" />
                </div>
              ) : selectedDayDetails.fwOcc.length === 0 && selectedDayDetails.dayEvents.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-4 text-center text-xs text-slate-400">
                  {!canUseBackend
                    ? 'Unlock the dashboard above to load saved events for this date.'
                    : 'No events or firmware occasions on this date.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDayDetails.fwOcc.map((occ) => (
                    <div key={occ} className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs">
                      <div className="text-[10px] font-semibold uppercase text-amber-300">Firmware Built-in Occasion</div>
                      <div className="mt-0.5 font-semibold text-white">{occ}</div>
                    </div>
                  ))}

                  {selectedDayDetails.dayEvents.map((ev) => (
                    <div key={ev.id} className="rounded-2xl border border-slate-800 bg-[#060a15] p-3 text-xs transition hover:border-slate-700">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white">{ev.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {ev.time} • {ev.type}{ev.personName ? ` • ${ev.personName}` : ''}
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            aria-label={`Edit ${ev.title}`}
                            onClick={() => openEditEventModal(ev)}
                            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${ev.title}`}
                            onClick={() => handleDeleteEvent(ev)}
                            className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {ev.description && <p className="mt-1.5 text-[11px] text-slate-300">{ev.description}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <SyncStatusPill status={ev.transportStatus || ev.syncStatus} />
                        <UserLifecyclePill userStatus={ev.userStatus} />
                        {ev.animationPreset && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#8b9dff]/25 bg-[#121c3b]/80 px-2 py-0.5 text-[10px] text-[#b9c5ff]">
                            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                            {animPresetLabel(ev.animationPreset)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Search & Upcoming Events */}
            <section className="chitti-glass rounded-3xl p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Upcoming &amp; Search</h3>
                {loading && <span className="text-[11px] text-[#8b9dff]">Syncing...</span>}
              </div>

              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search calendar events"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search events, person, type..."
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] py-2 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none"
                />
              </div>

              {loading && events.length === 0 ? (
                <div className="space-y-2">
                  <div className="h-11 animate-pulse rounded-xl bg-slate-800/70" />
                  <div className="h-11 animate-pulse rounded-xl bg-slate-800/50" />
                </div>
              ) : filteredUpcomingEvents.length === 0 ? (
                <div className="rounded-xl border border-slate-800/70 bg-[#060a15] p-3 text-center text-xs text-slate-400">
                  No matching backend events.
                </div>
              ) : (
                <div className="chitti-scroll max-h-60 space-y-2 overflow-y-auto pr-1">
                  {filteredUpcomingEvents.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => {
                        const [yr, mo, dy] = ev.date.split('-').map(Number);
                        if (ev.repeat === 'YEARLY') {
                          const targetYr = viewYear >= yr ? viewYear : ([2026, 2027, 2028].includes(yr) ? yr : 2026);
                          const isLeap = (targetYr % 4 === 0 && targetYr % 100 !== 0) || targetYr % 400 === 0;
                          const effMo = String(mo).padStart(2, '0');
                          const effDy = (mo === 2 && dy === 29 && !isLeap) ? '28' : String(dy).padStart(2, '0');
                          setViewYear(targetYr);
                          setViewMonth(mo);
                          setSelectedDate(`${targetYr}-${effMo}-${effDy}`);
                          return;
                        }
                        setSelectedDate(ev.date);
                        if (yr >= 2026 && yr <= 2028) {
                          setViewYear(yr);
                          setViewMonth(mo);
                        }
                      }}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-800/80 bg-[#060a15] px-3 py-2 text-left text-xs transition hover:border-[#8b9dff]/40 hover:bg-[#0b1224]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">{ev.title}</div>
                        <div className="tabular-nums text-[11px] text-slate-400">{ev.date} • {ev.time}</div>
                      </div>
                      <span className="ml-2 shrink-0 text-[10px] font-medium text-[#a8b6ff]">{ev.type}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {activeTab === 'alarms' && (
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white sm:text-base">Smart Alarms (Asia/Kolkata)</h3>
              <p className="text-xs text-slate-400">
                Dedicated OLED alarm animations stay visible until dismissed by physical touch on CHITTI
              </p>
            </div>
            <button
              type="button"
              onClick={openNewAlarmModal}
              disabled={!canUseBackend}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-45"
            >
              <AlarmClock className="h-3.5 w-3.5" aria-hidden="true" /> Set Alarm
            </button>
          </div>

          {alarmItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-6 text-center text-xs text-slate-400">
              {!canUseBackend
                ? 'Unlock the dashboard above to load and manage alarms.'
                : 'No alarms scheduled yet. Click "Set Alarm" or ask CHITTI Chat: "Set an alarm today at 3 PM for my meeting".'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {alarmItems.map((rem) => (
                <div
                  key={rem.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-[#060a15] p-3.5 text-xs transition hover:border-amber-400/45"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <AlarmClock className="h-4 w-4 text-amber-300" aria-hidden="true" />
                      <span className="font-semibold text-white">{rem.title}</span>
                      <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                        {rem.startTime} IST
                      </span>
                      <span className="rounded-full border border-[#8b9dff]/30 bg-[#121c3b] px-2 py-0.5 text-[10px] text-[#b9c5ff]">
                        {animPresetLabel(rem.animationPreset)}
                      </span>
                      <UserLifecyclePill userStatus={rem.userStatus} />
                      <SyncStatusPill status={rem.transportStatus || rem.syncStatus} />
                    </div>
                    <p className="mt-1 text-slate-300">{rem.message}</p>
                    <div className="mt-1 flex flex-wrap gap-3 tabular-nums text-[11px] text-slate-400">
                      <span>Date: {rem.startDate}</span>
                      <span>Next ring: {rem.nextRunAt ? new Date(rem.nextRunAt).toLocaleString() : 'Completed / Disabled'}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {(rem.displayState === 'QUEUED' || rem.displayState === 'DISPLAYED') && (
                      <button
                        type="button"
                        onClick={() => dismissReminderFromDashboard(rem.id).then(loadScheduleData)}
                        className="rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[10px] font-medium text-sky-300 transition hover:bg-sky-500/20"
                      >
                        Stop Alarm
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(rem.enabled)}
                      aria-label={`Toggle alarm ${rem.title}`}
                      onClick={() => handleToggleReminder(rem)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        rem.enabled
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {rem.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit alarm ${rem.title}`}
                      onClick={() => openEditReminderModal(rem)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                    >
                      <Edit3 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete alarm ${rem.title}`}
                      onClick={() => handleDeleteReminder(rem)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'reminders' && (
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white sm:text-base">Scheduled Reminders (Asia/Kolkata)</h3>
              <p className="text-xs text-slate-400">
                Custom &amp; recurring reminders with persistent OLED animations
              </p>
            </div>
            <button
              type="button"
              onClick={openNewReminderModal}
              disabled={!canUseBackend}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Reminder
            </button>
          </div>

          {loading && nonAlarmReminders.length === 0 ? (
            <div className="space-y-2.5">
              <div className="h-20 animate-pulse rounded-2xl bg-slate-800/70" />
              <div className="h-20 animate-pulse rounded-2xl bg-slate-800/50" />
            </div>
          ) : nonAlarmReminders.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-6 text-center text-xs text-slate-400">
              {!canUseBackend
                ? 'Unlock the dashboard above to load and manage reminders.'
                : 'No custom reminders configured yet. Click "Add Reminder" to schedule one.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {nonAlarmReminders.map((rem) => (
                <div
                  key={rem.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#060a15] p-3.5 text-xs transition hover:border-slate-700"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{rem.title}</span>
                      <span className="rounded-full border border-[#8b9dff]/30 bg-[#8b9dff]/10 px-2 py-0.5 text-[10px] text-[#b9c5ff]">
                        {rem.type}
                      </span>
                      <UserLifecyclePill userStatus={rem.userStatus} />
                      <SyncStatusPill status={rem.transportStatus || rem.syncStatus} />
                    </div>
                    <p className="mt-1 text-slate-300">{rem.message}</p>
                    <div className="mt-1 flex flex-wrap gap-3 tabular-nums text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" /> Start: {rem.startDate} {rem.startTime} ({rem.timezone})
                      </span>
                      <span>
                        Next run: {rem.nextRunAt ? new Date(rem.nextRunAt).toLocaleString() : 'Completed / Disabled'}
                      </span>
                      <span>Triggered: {rem.triggerCount || 0}×</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {(rem.displayState === 'QUEUED' || rem.displayState === 'DISPLAYED') && (
                      <>
                        <button
                          type="button"
                          onClick={() => snoozeReminderFromDashboard(rem.id, 15).then(loadScheduleData)}
                          className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10px] font-medium text-amber-300 transition hover:bg-amber-500/20"
                        >
                          Snooze 15m
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissReminderFromDashboard(rem.id).then(loadScheduleData)}
                          className="rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[10px] font-medium text-sky-300 transition hover:bg-sky-500/20"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(rem.enabled)}
                      aria-label={`Toggle reminder ${rem.title}`}
                      onClick={() => handleToggleReminder(rem)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        rem.enabled
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                      }`}
                    >
                      {rem.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit reminder ${rem.title}`}
                      onClick={() => openEditReminderModal(rem)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                    >
                      <Edit3 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete reminder ${rem.title}`}
                      onClick={() => handleDeleteReminder(rem)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'water' && (() => {
        const intakeCount = hydration?.intake?.waterCount ?? confirmedStatus?.waterCount ?? 0;
        const intakeGoal = hydration?.intake?.waterGoal ?? hydration?.config?.waterGoal ?? confirmedStatus?.waterGoal ?? 8;
        const progressPct = intakeGoal > 0 ? Math.min(100, Math.round((intakeCount / intakeGoal) * 100)) : 0;
        const waterDate = hydration?.intake?.waterDate || todayIst;
        return (
          <section className="chitti-glass space-y-4 rounded-3xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Hydration Tracking &amp; Smart Water Reminders</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Date: <span className="text-slate-200">{waterDate}</span> • Today:{' '}
                  <span className="font-semibold text-white">
                    {intakeCount} / {intakeGoal} glasses
                  </span>
                  {intakeCount >= intakeGoal && (
                    <span className="ml-2 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Goal Reached
                    </span>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => triggerPage('WATER', { durationMs: 5600, wakeIfSleeping: true })}
                  className="rounded-xl border border-slate-700 bg-[#070c1a] px-3 py-2 text-xs font-medium text-slate-200 hover:border-[#8b9dff]/40"
                >
                  Play Drink Animation
                </button>
                <button
                  type="button"
                  onClick={triggerWaterLog}
                  disabled={!canUseBackend}
                  className="rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5] disabled:opacity-45"
                >
                  Log +1 Glass
                </button>
              </div>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-[#5e72eb] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <form
              onSubmit={handleSaveHydrationSettings}
              className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-[#060a15] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4"
            >
              <div>
                <label className="mb-1 block text-slate-400">Daily Goal (glasses)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={hydrationDraft.waterGoal}
                  onChange={(e) => setHydrationDraft((d) => ({ ...d, waterGoal: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#0a1022] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Reminder Interval (minutes)</label>
                <input
                  type="number"
                  min={15}
                  max={720}
                  step={5}
                  value={hydrationDraft.waterIntervalMinutes}
                  onChange={(e) => setHydrationDraft((d) => ({ ...d, waterIntervalMinutes: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#0a1022] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Active Window (Start – End Hour IST)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={23}
                    aria-label="Start hour"
                    value={hydrationDraft.waterStartHour}
                    onChange={(e) => setHydrationDraft((d) => ({ ...d, waterStartHour: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-800 bg-[#0a1022] px-3 py-2 text-white focus:outline-none"
                  />
                  <span className="text-slate-500">to</span>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    aria-label="End hour"
                    value={hydrationDraft.waterEndHour}
                    onChange={(e) => setHydrationDraft((d) => ({ ...d, waterEndHour: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-800 bg-[#0a1022] px-3 py-2 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2">
                <label className="flex items-center gap-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={hydrationDraft.waterReminderEnabled}
                    onChange={(e) => setHydrationDraft((d) => ({ ...d, waterReminderEnabled: e.target.checked }))}
                  />
                  <span>Water reminders enabled</span>
                </label>
                <label className="flex items-center gap-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={hydrationDraft.persistentUntilTouch}
                    onChange={(e) => setHydrationDraft((d) => ({ ...d, persistentUntilTouch: e.target.checked }))}
                  />
                  <span>Sticky until physical touch</span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-3 sm:col-span-2 lg:col-span-4">
                <span className="text-[11px] text-slate-400">
                  Physical touch on CHITTI&apos;s water reminder confirms +1 glass and syncs automatically.
                </span>
                <button
                  type="submit"
                  disabled={!canUseBackend || hydrationSaving}
                  className="rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5] disabled:opacity-45"
                >
                  {hydrationSaving ? 'Saving...' : 'Save Hydration Settings'}
                </button>
              </div>
            </form>
          </section>
        );
      })()}

      {/* Event Create / Edit Modal */}
      {showEventModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-modal-title"
          onClick={() => setShowEventModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEvent}
            className="chitti-glass chitti-scroll animate-chitti-fade-up max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl p-4 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h4 id="event-modal-title" className="text-sm font-bold text-white">
                {editingEvent ? 'Edit Calendar Event' : 'Create Calendar Event'}
              </h4>
              <button
                type="button"
                aria-label="Close event modal"
                onClick={() => setShowEventModal(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">Event Title *</label>
                <input
                  required
                  maxLength={80}
                  value={eventForm.title}
                  onChange={(e) => setEventForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:border-[#8b9dff] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Event Type</label>
                <select
                  value={eventForm.type}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    const nextIsAlarm = nextType === 'ALARM';
                    const autoYearly = ['BIRTHDAY', 'WEDDING', 'ANNIVERSARY', 'FESTIVAL'].includes(nextType);
                    setEventForm((f) => ({
                      ...f,
                      type: nextType,
                      isAlarm: nextIsAlarm,
                      repeat: !editingEvent && autoYearly ? 'YEARLY' : (!editingEvent && nextIsAlarm ? 'NONE' : f.repeat),
                      animationPreset: defaultAnimPresetForCategory(nextIsAlarm ? 'ALARM' : nextType)
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {EVENT_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">OLED Animation Preset</label>
                <select
                  value={eventForm.animationPreset}
                  onChange={(e) => setEventForm((f) => ({ ...f, animationPreset: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {ANIMATION_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Person Name (optional)</label>
                <input
                  maxLength={60}
                  value={eventForm.personName}
                  onChange={(e) => setEventForm((f) => ({ ...f, personName: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Date (supports Feb 29 leap years) *</label>
                <input
                  type="date"
                  min="1900-01-01"
                  max="2099-12-31"
                  required
                  value={eventForm.date}
                  onChange={(e) => setEventForm((f) => ({ ...f, date: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Time (24h IST)</label>
                <input
                  type="time"
                  required
                  value={eventForm.time}
                  onChange={(e) => setEventForm((f) => ({ ...f, time: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Repeat</label>
                <select
                  value={eventForm.repeat}
                  onChange={(e) => setEventForm((f) => ({ ...f, repeat: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  <option value="NONE">One-time</option>
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="YEARLY">Yearly</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Reminder Lead (mins)</label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={eventForm.reminderMinutesBefore}
                  onChange={(e) => setEventForm((f) => ({ ...f, reminderMinutesBefore: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">Description</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={eventForm.description}
                  onChange={(e) => setEventForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={eventForm.reminderEnabled}
                  onChange={(e) => setEventForm((f) => ({ ...f, reminderEnabled: e.target.checked }))}
                />
                <span className="text-slate-200">Schedule automatic backend reminder for this event</span>
              </label>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5]"
              >
                {editingEvent ? 'Save Changes' : 'Create Event'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reminder Create / Edit Modal */}
      {showReminderModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reminder-modal-title"
          onClick={() => setShowReminderModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveReminder}
            className="chitti-glass chitti-scroll animate-chitti-fade-up max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl p-4 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h4 id="reminder-modal-title" className="text-sm font-bold text-white">
                {editingReminder
                  ? (reminderForm.isAlarm ? 'Edit Smart Alarm' : 'Edit Reminder')
                  : (reminderForm.isAlarm ? 'Set Smart Alarm' : 'New Recurring / Custom Reminder')}
              </h4>
              <button
                type="button"
                aria-label="Close reminder modal"
                onClick={() => setShowReminderModal(false)}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-slate-400">Title *</label>
                <input
                  required
                  maxLength={80}
                  value={reminderForm.title}
                  onChange={(e) => setReminderForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder={reminderForm.isAlarm ? 'e.g., Team Meeting' : 'e.g., Stretch Break'}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Category</label>
                <select
                  value={reminderForm.reminderCategory}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setReminderForm((f) => ({
                      ...f,
                      reminderCategory: cat,
                      isAlarm: cat === 'ALARM',
                      animationPreset: defaultAnimPresetForCategory(cat)
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {REMINDER_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Schedule Repeat</label>
                <select
                  value={reminderForm.type}
                  onChange={(e) => setReminderForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {REMINDER_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-slate-400">OLED Animation Preset</label>
                <select
                  value={reminderForm.animationPreset}
                  onChange={(e) => setReminderForm((f) => ({ ...f, animationPreset: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {ANIMATION_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-slate-400">OLED Reminder Message (max 127 chars) *</label>
                <input
                  required
                  maxLength={127}
                  value={reminderForm.message}
                  onChange={(e) => setReminderForm((f) => ({ ...f, message: e.target.value }))}
                  placeholder="e.g., Stand up and stretch!"
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Start Date</label>
                <input
                  type="date"
                  required
                  value={reminderForm.startDate}
                  onChange={(e) => setReminderForm((f) => ({ ...f, startDate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Start Time (Asia/Kolkata)</label>
                <input
                  type="time"
                  required
                  value={reminderForm.startTime}
                  onChange={(e) => setReminderForm((f) => ({ ...f, startTime: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              {(reminderForm.type === 'HOURLY' || reminderForm.type === 'CUSTOM') && (
                <div>
                  <label className="mb-1 block text-slate-400">Repeat Every (hours)</label>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={reminderForm.repeatIntervalHours}
                    onChange={(e) => setReminderForm((f) => ({ ...f, repeatIntervalHours: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-slate-400">End Date (optional)</label>
                <input
                  type="date"
                  value={reminderForm.endDate}
                  onChange={(e) => setReminderForm((f) => ({ ...f, endDate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              {reminderForm.type === 'WEEKLY' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-400">Repeat Days</label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((wd, idx) => {
                      const active = reminderForm.repeatDaysOfWeek.includes(idx);
                      return (
                        <button
                          key={wd}
                          type="button"
                          onClick={() =>
                            setReminderForm((f) => ({
                              ...f,
                              repeatDaysOfWeek: active
                                ? f.repeatDaysOfWeek.filter((d) => d !== idx)
                                : [...f.repeatDaysOfWeek, idx]
                            }))
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                            active
                              ? 'border-[#8b9dff] bg-[#5e72eb]/35 text-white'
                              : 'border-slate-800 bg-[#060a15] text-slate-400'
                          }`}
                        >
                          {wd}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={reminderForm.enabled}
                  onChange={(e) => setReminderForm((f) => ({ ...f, enabled: e.target.checked }))}
                />
                <span className="text-slate-200">Reminder enabled (Timezone: {reminderForm.timezone})</span>
              </label>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#5e72eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5]"
              >
                {editingReminder ? 'Save Changes' : (reminderForm.isAlarm ? 'Set Alarm' : 'Schedule Reminder')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          onClick={() => setDeleteTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="chitti-glass animate-chitti-fade-up w-full max-w-sm rounded-3xl p-5 text-xs"
          >
            <h4 id="delete-confirm-title" className="text-sm font-bold text-white">
              Delete {deleteTarget.kind === 'event' ? 'Calendar Event' : (deleteTarget.item?.isAlarm ? 'Smart Alarm' : 'Reminder')}?
            </h4>
            <p className="mt-2 leading-relaxed text-slate-300">
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-white">&quot;{deleteTarget.item?.title}&quot;</span>?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteTarget}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
