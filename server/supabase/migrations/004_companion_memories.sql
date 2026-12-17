-- CHITTI AI - Stage 6.3 Migration 004: Companion Long-Term Memories (Strictly Additive)
-- Review before executing in Supabase SQL Editor. Do not run until Phase 4 approval.
-- Standalone by design: chitti_devices is NOT referenced as a rigid FK so curated memories
-- persist independently even if device telemetry records are pruned or reset.

CREATE TABLE IF NOT EXISTS public.chitti_companion_memories (
  id UUID PRIMARY KEY,
  device_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('PREFERENCE', 'PROJECT', 'FACT', 'SUMMARY')),
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  source_session TEXT NULL,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chitti_memories_device_pinned
  ON public.chitti_companion_memories (device_id, pinned DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chitti_memories_device_category
  ON public.chitti_companion_memories (device_id, category, updated_at DESC);

ALTER TABLE public.chitti_companion_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_public_companion_memories" ON public.chitti_companion_memories;
CREATE POLICY "deny_public_companion_memories" ON public.chitti_companion_memories
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.chitti_companion_memories
  TO service_role;
