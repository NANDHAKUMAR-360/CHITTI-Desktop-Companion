-- CHITTI AI - Supabase PostgreSQL Initial Schema & Row Level Security
-- Safe to run via Supabase SQL Editor or Supabase CLI migrations.

CREATE TABLE IF NOT EXISTS public.chitti_devices (
  device_id TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_ms BIGINT NOT NULL,
  heartbeat_count INTEGER NOT NULL DEFAULT 0,
  status JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chitti_commands (
  id UUID PRIMARY KEY,
  device_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'DELIVERED', 'ACKNOWLEDGED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ NULL,
  acknowledged_at TIMESTAMPTZ NULL,
  delivery_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_chitti_commands_device_status
  ON public.chitti_commands (device_id, status, created_at);

CREATE TABLE IF NOT EXISTS public.chitti_calendar_events (
  id UUID PRIMARY KEY,
  device_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  event_date DATE NOT NULL,
  event_time TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  person_name TEXT NOT NULL DEFAULT '',
  repeat_rule TEXT NOT NULL DEFAULT 'NONE',
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 0,
  linked_reminder_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chitti_events_device_date
  ON public.chitti_calendar_events (device_id, event_date);

CREATE TABLE IF NOT EXISTS public.chitti_reminders (
  id UUID PRIMARY KEY,
  device_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL,
  start_date DATE NOT NULL,
  start_time TEXT NOT NULL,
  end_date DATE NULL,
  repeat_interval_hours INTEGER NOT NULL DEFAULT 1,
  repeat_days_of_week JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  source_event_id UUID NULL REFERENCES public.chitti_calendar_events(id) ON DELETE SET NULL,
  trigger_count INTEGER NOT NULL DEFAULT 0,
  last_triggered_at TIMESTAMPTZ NULL,
  last_slot_key TEXT NULL,
  last_command_id UUID NULL REFERENCES public.chitti_commands(id) ON DELETE SET NULL,
  next_run_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chitti_reminders_device_next
  ON public.chitti_reminders (device_id, enabled, next_run_at);

CREATE TABLE IF NOT EXISTS public.chitti_reminder_logs (
  id UUID PRIMARY KEY,
  device_id TEXT NOT NULL,
  reminder_id UUID NULL REFERENCES public.chitti_reminders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  command_id UUID NULL REFERENCES public.chitti_commands(id) ON DELETE SET NULL,
  slot_key TEXT NULL,
  triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chitti_reminder_logs_device_time
  ON public.chitti_reminder_logs (device_id, triggered_at DESC);

-- Enable Row Level Security on all tables.
-- Backend uses SUPABASE_SERVICE_ROLE_KEY (server-side only).
-- Direct public anon/authenticated client access is explicitly denied.
ALTER TABLE public.chitti_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chitti_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chitti_calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chitti_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chitti_reminder_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_public_devices" ON public.chitti_devices;
CREATE POLICY "deny_public_devices" ON public.chitti_devices
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_public_commands" ON public.chitti_commands;
CREATE POLICY "deny_public_commands" ON public.chitti_commands
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_public_events" ON public.chitti_calendar_events;
CREATE POLICY "deny_public_events" ON public.chitti_calendar_events
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_public_reminders" ON public.chitti_reminders;
CREATE POLICY "deny_public_reminders" ON public.chitti_reminders
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_public_reminder_logs" ON public.chitti_reminder_logs;
CREATE POLICY "deny_public_reminder_logs" ON public.chitti_reminder_logs
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
