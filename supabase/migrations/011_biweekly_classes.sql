-- ============================================================
-- JARVIS — every-other-week classes (e.g. biweekly labs)
-- Migration: 011_biweekly_classes.sql
--
-- class_meetings.week_anchor: a date the meeting falls on (any week it
-- meets). NULL = every week, as before. When set, the meeting only happens
-- in weeks an even number of weeks away from the anchor's week.
--
-- Rerunnable: yes
-- ============================================================

ALTER TABLE public.class_meetings
  ADD COLUMN IF NOT EXISTS week_anchor DATE;
