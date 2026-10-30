-- ============================================================
-- JARVIS — Google Calendar export (Phase 6)
-- Migration: 008_google_calendar.sql
--
-- 1. google_calendar_links: one Google connection per user. The
--    refresh token and the pending OAuth state are server-only: the
--    browser can read the status columns and disconnect, nothing else.
--    Connecting and syncing go through the google-calendar Edge
--    Function (service role).
-- 2. pg_cron job: export every hour, as a backstop for changes the
--    app doesn't sync right away (Brightspace imports, Quick Panel
--    window edits). Reuses the vault secrets created for Phase 3C
--    (jarvis_project_url, jarvis_cron_secret).
--
-- Rerunnable: yes
-- Secrets  : none (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are Edge
--            Function secrets, see docs/GOOGLE-CALENDAR-SETUP.md)
-- ============================================================


-- ------------------------------------------------------------
-- TABLE: public.google_calendar_links
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.google_calendar_links (
  user_id                 UUID         NOT NULL
                            REFERENCES auth.users(id) ON DELETE CASCADE,
  refresh_token           TEXT,
  calendar_id             TEXT,
  time_zone               TEXT         NOT NULL DEFAULT 'America/Toronto',
  oauth_state             TEXT,
  oauth_state_expires_at  TIMESTAMPTZ,
  connected_at            TIMESTAMPTZ,
  last_synced_at          TIMESTAMPTZ,
  last_status             TEXT,
  last_message            TEXT,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT google_calendar_links_pkey
    PRIMARY KEY (user_id),

  CONSTRAINT google_calendar_links_status_check
    CHECK (last_status IS NULL OR last_status IN ('ok', 'error'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_google_calendar_links_oauth_state
  ON public.google_calendar_links (oauth_state)
  WHERE oauth_state IS NOT NULL;

ALTER TABLE public.google_calendar_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "google_calendar_links_select" ON public.google_calendar_links;
DROP POLICY IF EXISTS "google_calendar_links_delete" ON public.google_calendar_links;

CREATE POLICY "google_calendar_links_select"
  ON public.google_calendar_links
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Lets a user drop a half-finished connection without the Edge Function.
-- Disconnecting normally goes through the function, which also revokes the
-- token and removes the JARVIS calendar from Google.
CREATE POLICY "google_calendar_links_delete"
  ON public.google_calendar_links
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Browser: status only (no refresh_token, oauth_state or calendar_id).
REVOKE ALL ON public.google_calendar_links FROM anon, authenticated;
GRANT SELECT (user_id, time_zone, connected_at, last_synced_at, last_status, last_message, created_at, updated_at)
  ON public.google_calendar_links TO authenticated;
GRANT DELETE ON public.google_calendar_links TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.google_calendar_links TO service_role;

-- The export reads assignments and course colors on the user's behalf.
GRANT SELECT ON public.assignments      TO service_role;
GRANT SELECT ON public.user_preferences TO service_role;


-- ------------------------------------------------------------
-- pg_cron: export every hour (at :41 to stay clear of the
-- Brightspace sync at :17). cron.schedule with an existing job
-- name updates that job.
-- ------------------------------------------------------------

SELECT cron.schedule(
  'jarvis-sync-google-calendar',
  '41 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'jarvis_project_url')
               || '/functions/v1/google-calendar',
    headers := jsonb_build_object(
                 'Content-Type',  'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'jarvis_cron_secret')),
    body    := '{"action":"sync"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
