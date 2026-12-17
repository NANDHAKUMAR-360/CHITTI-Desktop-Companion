-- CHITTI AI - Stage 5 Migration 003: Backend service_role Grants (Strictly Additive)
-- Resolves PostgreSQL 42501 ("permission denied for table chitti_devices") without weakening RLS.
-- Public anon and authenticated roles remain explicitly denied by RLS policies.

GRANT USAGE ON SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE
    public.chitti_devices,
    public.chitti_commands,
    public.chitti_calendar_events,
    public.chitti_reminders,
    public.chitti_reminder_logs,
    public.chitti_dashboard_settings
  TO service_role;
