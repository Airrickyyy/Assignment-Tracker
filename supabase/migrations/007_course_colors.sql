-- ============================================================
-- JARVIS — course color coding
-- Migration: 007_course_colors.sql
--
-- user_preferences.course_colors: { "<COURSE KEY>": <palette slot 0-7> }
-- e.g. { "SYSC2310": 0, "SYSC1006": 1 }. Keys are course names
-- upper-cased with spaces removed (src/lib/courseColors.js).
--
-- Rerunnable: yes
-- ============================================================

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS course_colors JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.user_preferences
  DROP CONSTRAINT IF EXISTS user_preferences_course_colors_check;

ALTER TABLE public.user_preferences
  ADD CONSTRAINT user_preferences_course_colors_check
  CHECK (jsonb_typeof(course_colors) = 'object' AND pg_column_size(course_colors) <= 8192);
