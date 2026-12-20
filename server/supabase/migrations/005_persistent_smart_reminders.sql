-- CHITTI AI - Stage 7.2 Migration 005: Persistent Smart Reminders & Hydration Foundation (Strictly Additive)
-- Safe to run after 001_initial_schema.sql, 002_dashboard_settings_and_rls.sql, 003_service_role_grants.sql,
-- and 004_companion_memories.sql. Backward-compatible with existing firmware v4.4.0.

-- 1. Extend public.chitti_reminders for persistent OLED display & touch dismissal lifecycle
ALTER TABLE public.chitti_reminders
  ADD COLUMN IF NOT EXISTS persistent_until_touch BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS priority SMALLINT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS display_state TEXT NOT NULL DEFAULT 'IDLE',
  ADD COLUMN IF NOT EXISTS displayed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS dismiss_source TEXT NULL,
  ADD COLUMN IF NOT EXISTS last_dismissed_slot TEXT NULL,
  ADD COLUMN IF NOT EXISTS snooze_until TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS reminder_category TEXT NOT NULL DEFAULT 'CUSTOM',
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT NULL;

ALTER TABLE public.chitti_reminders
  DROP CONSTRAINT IF EXISTS chk_chitti_reminders_priority,
  ADD CONSTRAINT chk_chitti_reminders_priority
    CHECK (priority BETWEEN 1 AND 4);

ALTER TABLE public.chitti_reminders
  DROP CONSTRAINT IF EXISTS chk_chitti_reminders_display_state,
  ADD CONSTRAINT chk_chitti_reminders_display_state
    CHECK (display_state IN ('IDLE', 'QUEUED', 'DISPLAYED', 'DISMISSED', 'SNOOZED', 'EXPIRED'));

ALTER TABLE public.chitti_reminders
  DROP CONSTRAINT IF EXISTS chk_chitti_reminders_dismiss_source,
  ADD CONSTRAINT chk_chitti_reminders_dismiss_source
    CHECK (dismiss_source IS NULL OR dismiss_source IN ('TOUCH', 'DASHBOARD', 'AUTO_EXPIRED'));

ALTER TABLE public.chitti_reminders
  DROP CONSTRAINT IF EXISTS chk_chitti_reminders_category,
  ADD CONSTRAINT chk_chitti_reminders_category
    CHECK (reminder_category IN ('WATER', 'BIRTHDAY', 'OCCASION', 'CUSTOM'));

-- Queue ordering index: pending/active OLED reminders ordered by priority then schedule time
CREATE INDEX IF NOT EXISTS idx_chitti_reminders_queue_priority
  ON public.chitti_reminders (device_id, display_state, priority DESC, next_run_at ASC, created_at ASC);

-- Duplicate reminder prevention when a deterministic dedupe_key is assigned
CREATE UNIQUE INDEX IF NOT EXISTS idx_chitti_reminders_device_dedupe_unique
  ON public.chitti_reminders (device_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- 2. Extend public.chitti_reminder_logs to audit physical/dashboard dismissals alongside triggers
ALTER TABLE public.chitti_reminder_logs
  ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS dismiss_source TEXT NULL;

ALTER TABLE public.chitti_reminder_logs
  DROP CONSTRAINT IF EXISTS chk_chitti_reminder_logs_dismiss_source,
  ADD CONSTRAINT chk_chitti_reminder_logs_dismiss_source
    CHECK (dismiss_source IS NULL OR dismiss_source IN ('TOUCH', 'DASHBOARD', 'AUTO_EXPIRED'));

CREATE INDEX IF NOT EXISTS idx_chitti_reminder_logs_reminder_slot
  ON public.chitti_reminder_logs (device_id, reminder_id, triggered_at DESC);

-- 3. Hydration configuration & daily intake persistence (survives ESP32 reboot)
CREATE TABLE IF NOT EXISTS public.chitti_hydration_state (
  device_id TEXT PRIMARY KEY,
  water_goal INTEGER NOT NULL DEFAULT 8 CHECK (water_goal BETWEEN 1 AND 50),
  water_interval_minutes INTEGER NOT NULL DEFAULT 60 CHECK (water_interval_minutes BETWEEN 15 AND 720),
  water_start_hour SMALLINT NOT NULL DEFAULT 9 CHECK (water_start_hour BETWEEN 0 AND 23),
  water_end_hour SMALLINT NOT NULL DEFAULT 21 CHECK (water_end_hour BETWEEN 0 AND 23),
  water_count INTEGER NOT NULL DEFAULT 0 CHECK (water_count BETWEEN 0 AND 100),
  water_date DATE NULL,
  water_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  persistent_until_touch BOOLEAN NOT NULL DEFAULT TRUE,
  last_reminder_slot TEXT NULL,
  last_logged_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_chitti_hydration_hour_window CHECK (water_end_hour >= water_start_hour)
);

-- Enable Row Level Security & preserve strict deny-public model
ALTER TABLE public.chitti_hydration_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_public_hydration_state" ON public.chitti_hydration_state;
CREATE POLICY "deny_public_hydration_state" ON public.chitti_hydration_state
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.chitti_hydration_state
  TO service_role;
