-- ============================================================
-- JARVIS — courses turned off in Settings
-- Migration: 012_hidden_courses.sql
--
-- user_preferences.hidden_courses: course codes the user turned off
-- (e.g. {"CHEM 1101"}). Their assignments and classes are hidden in the app,
-- skipped by reminders and Google Calendar, and Brightspace doesn't import
-- new items for them. Nothing is deleted.
--
-- Rerunnable: yes
-- ============================================================

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS hidden_courses TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.user_preferences
  DROP CONSTRAINT IF EXISTS user_preferences_hidden_courses_check;

ALTER TABLE public.user_preferences
  ADD CONSTRAINT user_preferences_hidden_courses_check
  CHECK (cardinality(hidden_courses) <= 50);
