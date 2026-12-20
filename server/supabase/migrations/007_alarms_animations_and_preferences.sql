-- CHITTI AI - Stage 7.8 Migration 007: Alarms, Category Animation Presets & Dashboard Preferences (Strictly Additive)
-- Safe to run after 005_persistent_smart_reminders.sql and 006_reminder_expires_at_and_water_ops.sql.
-- Does NOT modify production data or break firmware v4.4.0 / v4.5.0.

-- 1. Extend chitti_calendar_events with alarm flag and OLED animation preset
ALTER TABLE public.chitti_calendar_events
  ADD COLUMN IF NOT EXISTS is_alarm BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS animation_preset TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_chitti_events_alarm_date
  ON public.chitti_calendar_events (device_id, is_alarm, event_date);

-- 2. Extend chitti_reminders with alarm flag, OLED animation preset, and expanded categories
ALTER TABLE public.chitti_reminders
  ADD COLUMN IF NOT EXISTS is_alarm BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS animation_preset TEXT NULL;

ALTER TABLE public.chitti_reminders
  DROP CONSTRAINT IF EXISTS chk_chitti_reminders_category,
  ADD CONSTRAINT chk_chitti_reminders_category
    CHECK (reminder_category IN ('WATER', 'BIRTHDAY', 'WEDDING', 'FESTIVAL', 'OCCASION', 'ALARM', 'CUSTOM'));

CREATE INDEX IF NOT EXISTS idx_chitti_reminders_alarm_next
  ON public.chitti_reminders (device_id, is_alarm, enabled, next_run_at);
