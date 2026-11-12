-- ============================================================
-- JARVIS — term dates and no-class days for the class schedule
-- Migration: 013_term_dates_breaks.sql
--
-- class_meetings.starts_on / ends_on: first and last date the meeting
-- happens (the term). NULL = no limit on that side, as before.
--
-- user_preferences.class_breaks: dates with no classes at all, e.g.
--   [{"label": "Reading week", "start": "2026-10-26", "end": "2026-10-30"}]
-- Stored with the other preferences so both desktop windows already have
-- them; no extra request per load.
--
-- Rerunnable: yes
-- ============================================================

ALTER TABLE public.class_meetings
  ADD COLUMN IF NOT EXISTS starts_on DATE,
  ADD COLUMN IF NOT EXISTS ends_on   DATE;

ALTER TABLE public.class_meetings
  DROP CONSTRAINT IF EXISTS class_meetings_term_check;

ALTER TABLE public.class_meetings
  ADD CONSTRAINT class_meetings_term_check
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on);

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS class_breaks JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.user_preferences
  DROP CONSTRAINT IF EXISTS user_preferences_class_breaks_check;

ALTER TABLE public.user_preferences
  ADD CONSTRAINT user_preferences_class_breaks_check
  CHECK (jsonb_typeof(class_breaks) = 'array' AND jsonb_array_length(class_breaks) <= 30);
