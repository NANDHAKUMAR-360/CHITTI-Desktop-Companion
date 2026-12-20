import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Edit3,
  Info,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { useChitti } from '../context/ChittiContext';
import { getFirmwareOccasionsForDate } from '../utils/constants';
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
  { id: 'ANNIVERSARY', label: 'Anniversary', dot: 'bg-rose-400' },
  { id: 'FESTIVAL', label: 'Festival', dot: 'bg-amber-400' },
  { id: 'SPECIAL_OCCASION', label: 'Special Occasion', dot: 'bg-[#8b9dff]' },
  { id: 'PERSONAL', label: 'Personal Event', dot: 'bg-emerald-400' },
  { id: 'CUSTOM', label: 'Custom Event', dot: 'bg-sky-400' }
];

const REMINDER_TYPES = [
  { id: 'ONE_TIME', label: 'One-Time' },
  { id: 'HOURLY', label: 'Hourly Recurring' },
  { id: 'DAILY', label: 'Daily Recurring' },
  { id: 'WEEKLY', label: 'Weekly Recurring' },
  { id: 'YEARLY_BIRTHDAY', label: 'Yearly Birthday' },
  { id: 'CUSTOM', label: 'Custom Interval' }
];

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
    ACKNOWLEDGED: { label: 'Acknowledged by ESP32', cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300' },
    DELIVERED: { label: 'Delivered to ESP32', cls: 'border-[#8b9dff]/40 bg-[#8b9dff]/15 text-[#b9c5ff]' },
    WAITING_FOR_DEVICE: { label: 'Waiting for device sync', cls: 'border-sky-500/35 bg-sky-500/12 text-sky-300' },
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

function eventMatchesDate(ev, dateStr) {
  if (ev.date === dateStr) return true;
  if (dateStr < ev.date) return false;
  if (ev.repeat === 'DAILY') return true;
  if (ev.repeat === 'YEARLY') return ev.date.slice(5) === dateStr.slice(5);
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

  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [eventForm, setEventForm] = useState({
    title: '',
    type: 'PERSONAL',
    date: selectedDate,
    time: '09:00',
    description: '',
    personName: '',
    repeat: 'NONE',
    reminderEnabled: true,
    reminderMinutesBefore: 0
  });

  const [showReminderModal, setShowReminderModal] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);
  const [reminderForm, setReminderForm] = useState({
    title: '',
    message: '',
    type: 'DAILY',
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
    if (!showEventModal && !showReminderModal) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setShowEventModal(false);
        setShowReminderModal(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showEventModal, showReminderModal]);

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
        setViewYear(2026);
        setViewMonth(12);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 12) {
      if (viewYear < 2027) {
        setViewYear(2027);
        setViewMonth(1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    if (todayIst.startsWith('2026') || todayIst.startsWith('2027')) {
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
      reminderMinutesBefore: 0
    });
    setShowEventModal(true);
  }

  function openEditEventModal(ev) {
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
      reminderMinutesBefore: ev.reminderMinutesBefore || 0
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
      if (editingEvent) {
        await updateCalendarEvent(editingEvent.id, eventForm);
        notify('success', 'Event Updated', `"${eventForm.title}" saved to backend.`);
      } else {
        await createCalendarEvent(eventForm);
        notify('success', 'Event Created', `"${eventForm.title}" saved to backend.`);
      }
      setShowEventModal(false);
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Event Save Failed', err.message);
    }
  }

  async function handleDeleteEvent(ev) {
    try {
      await deleteCalendarEvent(ev.id);
      notify('info', 'Event Deleted', `"${ev.title}" removed.`);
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
    setEditingReminder(rem);
    setReminderForm({
      title: rem.title,
      message: rem.message,
      type: rem.type,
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
      const payload = {
        ...reminderForm,
        endDate: reminderForm.endDate ? reminderForm.endDate : null,
        repeatIntervalHours: Number(reminderForm.repeatIntervalHours)
      };
      if (editingReminder) {
        await updateReminder(editingReminder.id, payload);
        notify('success', 'Reminder Updated', `"${payload.title}" saved (${payload.timezone}).`);
      } else {
        await createReminder(payload);
        notify('success', 'Reminder Scheduled', `"${payload.title}" persisted in backend.`);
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

  async function handleDeleteReminder(rem) {
    try {
      await deleteReminder(rem.id);
      notify('info', 'Reminder Deleted', `"${rem.title}" removed.`);
      await loadScheduleData();
    } catch (err) {
      notify('error', 'Delete Failed', err.message);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">
            Calendar &amp; Reminders (2026 – 2027)
          </h2>
          <p className="text-xs text-slate-400">
            Backend-persisted events &amp; <code className="text-[#a8b6ff]">Asia/Kolkata</code> reminder scheduler
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openNewEventModal()}
            disabled={!canUseBackend}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#6f82f5] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" /> New Event
          </button>
          <button
            type="button"
            onClick={openNewReminderModal}
            disabled={!canUseBackend}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#8b9dff]/40 bg-[#121c3b] px-3.5 py-2 text-xs font-semibold text-[#c7d1ff] hover:text-white disabled:opacity-45"
          >
            <Bell className="h-3.5 w-3.5" /> New Reminder
          </button>
        </div>
      </div>

      {/* Sync Architecture Notice */}
      <div className="rounded-2xl border border-[#8b9dff]/25 bg-[#0b1329]/80 p-3.5 text-xs text-slate-300">
        <div className="flex items-center gap-2 font-semibold text-[#b9c5ff]">
          <Info className="h-4 w-4 shrink-0" />
          Backend Persistence Active • Hardware Autonomous Sync Pending
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          Events &amp; reminders persist in backend{' '}
          <code className="text-[#a8b6ff]">
            {healthInfo?.storageType === 'supabase'
              ? 'Supabase PostgreSQL'
              : healthInfo?.storageType === 'json'
                ? 'store.json'
                : 'cloud/JSON storage'}
          </code>{' '}
          and fire via the backend scheduler into the ESP32 command queue (<code className="text-[#a8b6ff]">CUSTOM_TEXT</code>). Autonomous on-device NVS calendar storage requires a future firmware update.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'calendar', label: 'Monthly Calendar (2026–2027)', icon: CalendarDays },
          { id: 'reminders', label: `Reminders (${reminders.length})`, icon: Bell },
          { id: 'water', label: 'Hourly Water Schedule', icon: Droplets }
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
                  disabled={viewYear === 2027 && viewMonth === 12}
                  className="rounded-xl border border-slate-800 bg-[#070c1a] p-2 text-slate-300 hover:border-[#8b9dff]/40 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex rounded-xl border border-slate-800 bg-[#070c1a] p-0.5 text-xs">
                  {[2026, 2027].map((yr) => (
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
                      <div className="mt-2">
                        <SyncStatusPill status={ev.syncStatus} />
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
                        setSelectedDate(ev.date);
                        const [yr, mo] = ev.date.split('-').map(Number);
                        if (yr === 2026 || yr === 2027) {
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

      {activeTab === 'reminders' && (
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white sm:text-base">Backend Reminder Scheduler (Asia/Kolkata)</h3>
              <p className="text-xs text-slate-400">
                Recurring &amp; one-time reminders queue OLED notifications automatically without duplicating across restarts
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

          {loading && reminders.length === 0 ? (
            <div className="space-y-2.5">
              <div className="h-20 animate-pulse rounded-2xl bg-slate-800/70" />
              <div className="h-20 animate-pulse rounded-2xl bg-slate-800/50" />
            </div>
          ) : reminders.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-[#060a15] p-6 text-center text-xs text-slate-400">
              {!canUseBackend
                ? 'Unlock the dashboard above to load and manage reminders.'
                : 'No custom reminders configured yet. Click "Add Reminder" to schedule one in Asia/Kolkata.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {reminders.map((rem) => (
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
                      <SyncStatusPill status={rem.syncStatus} />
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

      {activeTab === 'water' && (
        <section className="chitti-glass rounded-3xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Firmware Hourly Water Reminder (09:30 – 21:30 at :30)</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Runs natively in <code className="text-[#a8b6ff]">chitti_ai.ino</code> • Today:{' '}
                <span className="text-white">
                  {confirmedStatus ? `${confirmedStatus.waterCount ?? 0} / ${confirmedStatus.waterGoal ?? 8} glasses` : 'Offline'}
                </span>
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
                className="rounded-xl bg-[#5e72eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6f82f5]"
              >
                Log +1 Glass
              </button>
            </div>
          </div>
        </section>
      )}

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
                  onChange={(e) => setEventForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                >
                  {EVENT_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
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
                <label className="mb-1 block text-slate-400">Date (2026–2027)</label>
                <input
                  type="date"
                  min="2026-01-01"
                  max="2027-12-31"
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
                {editingReminder ? 'Edit Reminder' : 'New Recurring / Custom Reminder'}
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
                  className="w-full rounded-xl border border-slate-800 bg-[#060a15] px-3 py-2 text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-slate-400">Reminder Type</label>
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
                {editingReminder ? 'Save Reminder' : 'Schedule Reminder'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
