-- CHITTI AI - Stage 5 Migration 002: Dashboard Settings & RLS
-- Additive migration; safe to run after 001_initial_schema.sql.

CREATE TABLE IF NOT EXISTS public.chitti_dashboard_settings (
  device_id TEXT PRIMARY KEY,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.chitti_dashboard_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_public_settings" ON public.chitti_dashboard_settings;
CREATE POLICY "deny_public_settings" ON public.chitti_dashboard_settings
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
