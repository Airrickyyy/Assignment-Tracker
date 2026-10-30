# Google Calendar export — setup (Phase 6)

JARVIS → Google, one way. Each assignment becomes an all-day event on its due date in a
separate **JARVIS** calendar in your Google account. JARVIS asks only for the
`calendar.app.created` permission: it can manage calendars it created and nothing else,
so your own events are never read or changed.

Sync runs a few seconds after you add, edit or delete an assignment, after a Brightspace
import, every hour (pg_cron, as a backstop), and when you press **Sync now**.

`<ref>` below is the subdomain of `VITE_SUPABASE_URL` in `.env.local`.

## 1. Google Cloud project (once, ~10 minutes)

1. Go to <https://console.cloud.google.com/>, sign in with the Google account whose calendar
   you want, and create a project named **JARVIS**.
2. **APIs & Services → Library** → search **Google Calendar API** → **Enable**.
3. **Google Auth Platform** (called "OAuth consent screen" in older menus) → **Get started**:
   - App name **JARVIS**, your email as support and developer contact.
   - Audience: **External**.
4. **Data Access → Add or remove scopes** → paste
   `https://www.googleapis.com/auth/calendar.app.created` → **Update** → **Save**.
5. **Audience → Test users → Add users** → your Google address → **Save**.
   - Publishing status stays **Testing**: Google expires the connection about every 7 days,
     so Settings will ask you to **Connect** again once a week (nothing is lost).
   - To remove the weekly reconnect, **Publish app** (status **In production**). Google only
     allows that once Branding has a homepage URL and a privacy policy URL (on an authorized
     domain), so it waits until JARVIS is hosted (Phase 7). Decided 2026-10-30.
   - JARVIS isn't verified by Google, so when you connect you'll see "Google hasn't verified
     this app". That's expected for a personal app: click **Advanced → Go to JARVIS**.
6. **Clients → Create client**:
   - Application type **Web application**, name **JARVIS**.
   - Authorized redirect URI: `https://<ref>.supabase.co/functions/v1/google-calendar`
   - **Create**, then copy the **Client ID** and **Client secret**.

## 2. Supabase

1. Add the two values to `supabase/functions/.env` (gitignored, already holds the Phase 3C
   secrets):

   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```

2. Push the secrets and deploy (in a real PowerShell window, from the repo folder):

   ```
   npx supabase secrets set --env-file supabase/functions/.env --project-ref <ref>
   npx supabase functions deploy google-calendar --no-verify-jwt --use-api --project-ref <ref>
   ```

   `--no-verify-jwt` is required: Google's redirect back to the function carries no JWT.
   The function checks the user's JWT or the cron secret itself. A deploy can fail with a
   transient `500 internal error`; rerun it.

3. Run `supabase/migrations/008_google_calendar.sql` in the Supabase **SQL Editor**. It needs
   the `jarvis_project_url` / `jarvis_cron_secret` vault secrets from Phase 3C.

## 3. Connect

1. Rebuild the desktop app (`npm run desktop:build`) or use the web app.
2. **Settings → Google Calendar → Connect**. A Google page opens (system browser in the
   desktop app). Choose your account, accept the warning from step 1.5, and leave the
   calendar permission ticked.
3. The page says "JARVIS is connected…". Close it; Settings shows **Connected** within a few
   seconds.
4. In Google Calendar, a **JARVIS** calendar appears under "My calendars".

## Manual test checklist

- [ ] Connect → JARVIS calendar appears with your assignments on their due dates
- [ ] Course colors roughly match (Google has 11 fixed colors)
- [ ] Add an assignment in JARVIS → it appears in Google within ~10 s (refresh Google)
- [ ] Change its due date → the event moves; mark it complete → title gets ✓
- [ ] Delete it → the event disappears
- [ ] Delete the JARVIS calendar in Google → next sync recreates it
- [ ] Disconnect → the JARVIS calendar is removed from Google; assignments stay in JARVIS
- [ ] No Google reminders fire for these events (JARVIS does the reminding)

## Troubleshooting

- **"Google Calendar is not set up on the server yet."**: the secrets weren't pushed, or the
  function was deployed before they were. Redo step 2.
- **`redirect_uri_mismatch` on Google's page**: the redirect URI in step 1.6 must match
  exactly, with no trailing slash.
- **"Google access expired or was removed. Connect again."**: you removed JARVIS at
  <https://myaccount.google.com/permissions>, or the app is still in **Testing** (7-day
  expiry). Publish it (step 1.5) and connect again.
- Assignments due more than 120 days ago are not exported.
