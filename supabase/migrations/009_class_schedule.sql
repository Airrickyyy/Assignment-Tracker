-- ============================================================
-- JARVIS — weekly class schedule (Phase 5C "Today's schedule")
-- Migration: 009_class_schedule.sql
--
-- class_meetings: one row per weekly class meeting (a course that meets
-- Mon + Wed is two rows). Replaces the hard-coded sample schedule on the
-- Dashboard and feeds the Quick Panel's now/next line.
--
-- Rerunnable: yes
-- ============================================================


-- ------------------------------------------------------------
-- TABLE: public.class_meetings
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.class_meetings (
  id          UUID         NOT NULL DEFAULT gen_random_uuid(),
  user_id     UUID         NOT NULL DEFAULT auth.uid()
                REFERENCES auth.users(id) ON DELETE CASCADE,
  course      TEXT         NOT NULL,
  kind        TEXT         NOT NULL DEFAULT 'lecture',
  -- ISO weekday: 1 = Monday … 7 = Sunday
  weekday     SMALLINT     NOT NULL,
  start_time  TIME         NOT NULL,
  end_time    TIME         NOT NULL,
  location    TEXT         NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT class_meetings_pkey
    PRIMARY KEY (id),

  CONSTRAINT class_meetings_kind_check
    CHECK (kind IN ('lecture', 'lab', 'tutorial', 'seminar', 'other')),

  CONSTRAINT class_meetings_weekday_check
    CHECK (weekday BETWEEN 1 AND 7),

  CONSTRAINT class_meetings_order_check
    CHECK (end_time > start_time),

  CONSTRAINT class_meetings_text_check
    CHECK (length(course) BETWEEN 1 AND 200 AND length(location) <= 200)
);

CREATE INDEX IF NOT EXISTS idx_class_meetings_user_weekday
  ON public.class_meetings (user_id, weekday, start_time);

ALTER TABLE public.class_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "class_meetings_select" ON public.class_meetings;
DROP POLICY IF EXISTS "class_meetings_insert" ON public.class_meetings;
DROP POLICY IF EXISTS "class_meetings_update" ON public.class_meetings;
DROP POLICY IF EXISTS "class_meetings_delete" ON public.class_meetings;

CREATE POLICY "class_meetings_select"
  ON public.class_meetings
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "class_meetings_insert"
  ON public.class_meetings
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "class_meetings_update"
  ON public.class_meetings
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "class_meetings_delete"
  ON public.class_meetings
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Same least-privilege grants as the rest of the schema (see 003 / 004).
REVOKE ALL ON public.class_meetings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_meetings TO authenticated;
