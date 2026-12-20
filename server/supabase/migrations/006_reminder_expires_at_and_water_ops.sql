-- CHITTI AI - Stage 7.7 QA Remediation Migration 006 (Strictly Additive)
-- Safe to run after 005_persistent_smart_reminders.sql.
-- Do NOT modify 001-005 or apply automatically to production without review.

-- 1. Persist optional active-reminder expiry timestamp on chitti_reminders
ALTER TABLE public.chitti_reminders
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL;

-- 2. Persist bounded processed water operation IDs for restart-safe offline/API idempotency
ALTER TABLE public.chitti_hydration_state
  ADD COLUMN IF NOT EXISTS processed_op_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
