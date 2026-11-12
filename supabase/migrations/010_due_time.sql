-- ============================================================
-- JARVIS — optional due time for assignments
-- Migration: 010_due_time.sql
--
-- 1. assignments.due_time: local wall-clock time the assignment is due
--    (e.g. 17:00). NULL = no time, due by the end of due_date as before.
-- 2. brightspace_items.synced_due_time: the time the last Brightspace sync
--    wrote, so a re-sync only changes the time when Brightspace changed it.
--    Existing imports have NULL here, so the next sync fills in their
--    real deadline time (usually 23:59).
--
-- Rerunnable: yes
-- ============================================================

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS due_time TIME;

ALTER TABLE public.brightspace_items
  ADD COLUMN IF NOT EXISTS synced_due_time TIME;
