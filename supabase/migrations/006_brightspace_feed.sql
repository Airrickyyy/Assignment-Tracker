-- ============================================================
-- JARVIS — Brightspace calendar feed import (Phase 6)
-- Migration: 006_brightspace_feed.sql
--
-- 1. brightspace_feeds: one feed per user. The feed URL contains a
--    private token, so the browser can set or delete it but never
--    read it back (column-level SELECT grant leaves feed_url out).
-- 2. brightspace_items: which feed event became which assignment.
--    assignment_id goes NULL when the user deletes the assignment,
--    so a later sync doesn't bring it back. Service role only.
-- 3. completed_at trigger: an INSERT may supply completed_at (the
--    importer sets it to the deadline for past items) so imported
--    history doesn't show up as "completed today" in Progress.
-- 4. pg_cron job: sync every 3 hours. Reuses the vault secrets
--    created for Phase 3C (jarvis_project_url, jarvis_cron_secret).
--
-- Rerunnable: yes
-- Secrets  : none
-- ============================================================


-- ------------------------------------------------------------
-- TABLE: public.brightspace_feeds
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.brightspace_feeds (
  user_id         UUID         NOT NULL
                    REFERENCES auth.users(id) ON DELETE CASCADE,
  feed_url        TEXT         NOT NULL,
  time_zone       TEXT         NOT NULL DEFAULT 'America/Toronto',
  last_synced_at  TIMESTAMPTZ,
  last_status     TEXT,
  last_message    TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT brightspace_feeds_pkey
    PRIMARY KEY (user_id),

  CONSTRAINT brightspace_feeds_status_check
    CHECK (last_status IS NULL OR last_status IN ('ok', 'error'))
);

ALTER TABLE public.brightspace_feeds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "brightspace_feeds_select" ON public.brightspace_feeds;
DROP POLICY IF EXISTS "brightspace_feeds_delete" ON public.brightspace_feeds;

CREATE POLICY "brightspace_feeds_select"
  ON public.brightspace_feeds
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "brightspace_feeds_delete"
  ON public.brightspace_feeds
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Browser: read status (not the URL), disconnect. Inserts/updates go
-- through set_brightspace_feed().
REVOKE ALL ON public.brightspace_feeds FROM anon, authenticated;
GRANT SELECT (user_id, time_zone, last_synced_at, last_status, last_message, created_at, updated_at)
  ON public.brightspace_feeds TO authenticated;
GRANT DELETE ON public.brightspace_feeds TO authenticated;

GRANT SELECT, UPDATE ON public.brightspace_feeds TO service_role;


-- ------------------------------------------------------------
-- TABLE: public.brightspace_items
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.brightspace_items (
  user_id          UUID         NOT NULL
                     REFERENCES auth.users(id) ON DELETE CASCADE,
  uid              TEXT         NOT NULL,
  assignment_id    UUID
                     REFERENCES public.assignments(id) ON DELETE SET NULL,
  synced_title     TEXT         NOT NULL,
  synced_due_date  DATE         NOT NULL,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT brightspace_items_pkey
    PRIMARY KEY (user_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_brightspace_items_assignment_id
  ON public.brightspace_items (assignment_id);

-- RLS on, no policies → service role only.
ALTER TABLE public.brightspace_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.brightspace_items FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.brightspace_items TO service_role;

-- The sync function creates and updates assignments on the user's behalf.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignments      TO service_role;
GRANT SELECT                         ON public.user_preferences TO service_role;


-- ------------------------------------------------------------
-- FUNCTION: public.set_brightspace_feed
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_brightspace_feed(
  p_url        TEXT,
  p_time_zone  TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_url IS NULL OR p_url NOT LIKE 'https://%' OR length(p_url) > 2048
     OR position('/d2l/le/calendar/feed/' IN p_url) = 0 THEN
    RAISE EXCEPTION 'invalid Brightspace feed link';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_time_zone) THEN
    RAISE EXCEPTION 'invalid time zone';
  END IF;

  INSERT INTO public.brightspace_feeds (user_id, feed_url, time_zone)
  VALUES (auth.uid(), p_url, p_time_zone)
  ON CONFLICT (user_id) DO UPDATE
    SET feed_url       = EXCLUDED.feed_url,
        time_zone      = EXCLUDED.time_zone,
        last_status    = NULL,
        last_message   = NULL,
        updated_at     = now();
END;
$$;

REVOKE ALL     ON FUNCTION public.set_brightspace_feed(TEXT, TEXT) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_brightspace_feed(TEXT, TEXT) TO authenticated;


-- ------------------------------------------------------------
-- completed_at trigger (replaces 005's version)
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_assignment_completed_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'completed' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.completed_at := coalesce(NEW.completed_at, now());
    ELSIF OLD.status IS DISTINCT FROM 'completed' THEN
      NEW.completed_at := now();
    END IF;
  ELSE
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;


-- ------------------------------------------------------------
-- pg_cron: sync every 3 hours (at :17 to avoid the top of the hour)
-- cron.schedule with an existing job name updates that job.
-- ------------------------------------------------------------

SELECT cron.schedule(
  'jarvis-sync-brightspace',
  '17 */3 * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'jarvis_project_url')
               || '/functions/v1/sync-brightspace',
    headers := jsonb_build_object(
                 'Content-Type',  'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'jarvis_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
