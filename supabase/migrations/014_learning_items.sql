-- ============================================================
-- JARVIS — weekly learning list
-- Migration: 014_learning_items.sql
--
-- learning_items: things to learn / things not understood in class, one
-- row per item, grouped by week (week_start = that week's Monday). The
-- week's list is due Sunday 11:59 PM local time. Unfinished items from
-- past weeks stay "overdue" until checked off (later: they trigger
-- Instagram/YouTube blocking — see ROADMAP "Weekly learning list").
--
-- Rerunnable: yes
-- ============================================================

CREATE TABLE IF NOT EXISTS public.learning_items (
  id          UUID         NOT NULL DEFAULT gen_random_uuid(),
  user_id     UUID         NOT NULL DEFAULT auth.uid()
                REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start  DATE         NOT NULL,
  text        TEXT         NOT NULL,
  kind        TEXT         NOT NULL DEFAULT 'learn',
  course      TEXT         NOT NULL DEFAULT '',
  done        BOOLEAN      NOT NULL DEFAULT false,
  done_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT learning_items_pkey
    PRIMARY KEY (id),

  CONSTRAINT learning_items_kind_check
    CHECK (kind IN ('learn', 'confused')),

  -- week_start is always a Monday (ISO day of week 1).
  CONSTRAINT learning_items_week_check
    CHECK (extract(isodow FROM week_start) = 1),

  CONSTRAINT learning_items_text_check
    CHECK (length(text) BETWEEN 1 AND 300 AND length(course) <= 200)
);

CREATE INDEX IF NOT EXISTS idx_learning_items_user_week
  ON public.learning_items (user_id, week_start);

ALTER TABLE public.learning_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "learning_items_select" ON public.learning_items;
DROP POLICY IF EXISTS "learning_items_insert" ON public.learning_items;
DROP POLICY IF EXISTS "learning_items_update" ON public.learning_items;
DROP POLICY IF EXISTS "learning_items_delete" ON public.learning_items;

CREATE POLICY "learning_items_select"
  ON public.learning_items FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "learning_items_insert"
  ON public.learning_items FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "learning_items_update"
  ON public.learning_items FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "learning_items_delete"
  ON public.learning_items FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Same least-privilege grants as the rest of the schema (see 003 / 004).
REVOKE ALL ON public.learning_items FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.learning_items TO authenticated;
