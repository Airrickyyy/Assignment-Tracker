# JARVIS Roadmap & Living Status Tracker

> Living document. Update after every work session.
> **Status values:** Not started · In progress · Implemented · Verified
> A phase is only **Verified** when its acceptance criteria have actually been tested — code existing is not enough.

## Vision

A unified, persistent, AI-powered productivity assistant that understands the user's real tasks and schedule, works across devices, integrates with authorized services, and proactively helps the user stay organized — not just another assignment tracker or chatbot.

Core goals: academic productivity · reliable persistence · proactive reminders (even when JARVIS isn't the active tab) · a personal AI grounded in real data · desktop and mobile presence · external integrations (Brightspace, calendars) · a polished, cohesive JARVIS identity.

## How the phases fit

1. Core planner → data model and UX
2. Cloud sync → persistent, consistent data
3. Notifications → proactive
4. AI → natural-language, context-aware help
5. Desktop → persistent, Windows-integrated
6. Integrations → connected to the user's wider digital life
7. Deployment & polish → secure, reliable, maintainable

Work can overlap (e.g. browser notifications before desktop; integration research before AI is done), but **don't build advanced features on broken auth or unreliable sync.**

---

## Phase 1 — Core Planner

**Goal:** Foundational app — dashboard, assignment/task create/edit/complete/delete, due dates and status, upcoming/overdue summaries, settings, extensible structure.

- **Status:** Implemented (unverified in browser)
- **Implemented:** Dashboard, assignments view, calendar view, settings view, in-memory task toggle, sampleData — all present in repo as of commit `da3d009`.
- **Verified:** Code structure confirmed; acceptance criteria not manually tested end-to-end.
- **Outstanding:**
  - **Fixed 2026-10-12 — stale overdue status:** the stored `status` only updates on create/edit, so past-due `pending` assignments never showed as overdue (Dashboard card/banner, Priority items, Assignments "Overdue" filter). App now passes every view `withEffectiveStatus()` (`src/lib/assignmentStatus.js`), re-derived on the 5-minute tick. Also fixed: "Due This Week" skipped items due today; Upcoming Deadlines tagged today as "1 day" and past items as "Today". Regression tests in `Dashboard.test.jsx` + `assignmentStatus.test.js`; verified in Chrome against live data (6 overdue shown).
  - Browser walkthrough not done.
- **Next step:** Covered by Phase 3B manual test — treat as verified once that passes.

## Phase 2 — Cloud-Connected JARVIS

### 2A — Supabase Foundation

**Goal:** Supabase backend, database and schema, foundation for persistent user data.

- **Status:** Verified (RLS audit 2026-10-12)
- **Implemented:** `src/lib/supabaseClient.js`, `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` env vars. Schema, RLS and grants in `supabase/migrations/001`–`004` (run manually in SQL Editor).
- **Verified:** Client initializes; auth calls succeed.
- **RLS audit (2026-10-12), live database:**
  - RLS enabled on all 4 public tables (`assignments`, `user_preferences`, `push_subscriptions`, `push_reminders_sent`); no public views.
  - `assignments`, `user_preferences`: select/insert/update/delete restricted to `auth.uid() = user_id` (insert/update also WITH CHECK).
  - `push_subscriptions`: select/delete own rows; writes only via `register_push_subscription()` (SECURITY DEFINER, execute granted to `authenticated` only).
  - `push_reminders_sent`: no policies, no user grants → service role only.
  - `anon`: no table privileges at all. `authenticated`: only DELETE/INSERT/SELECT/UPDATE (push_subscriptions: DELETE/SELECT).
  - **Fixed:** `anon`/`authenticated` held TRUNCATE/TRIGGER/REFERENCES on every table (Supabase defaults; TRUNCATE bypasses RLS) → revoked in `004_revoke_unused_privileges.sql`.
  - `rls_auto_enable()` (not in repo) is Supabase's event trigger `ensure_rls` on `ddl_command_end` — auto-enables RLS on new tables; not callable directly. Keep.
- **Outstanding:** Re-run the audit when adding tables (query in session log 2026-10-12 / ask Claude).
- **Next step:** —

### 2B — Authentication

**Goal:** Sign-in/out, data tied to the right user, loading/session restore/error handling, no cross-user data leakage.

- **Status:** Implemented (unverified in browser)
- **Implemented:** Email magic-link auth via Supabase, session restore in `App.jsx`, `access_denied`/`otp_expired` redirect bug reportedly fixed.
- **Verified:** Session state machine (`undefined`→loading, `null`→signed-out, object→signed-in) confirmed in code.
- **Outstanding:** Multi-user isolation, token expiry handling not manually tested.
- **Next step:** Verify during Phase 3B browser test.

### 2C — Cloud Storage & Sync

**Goal:** Assignments in Supabase; load the authenticated user's data; persist reliably; handle refresh and session restore; stale local state never overwrites newer cloud data; no updates lost during loading/auth transitions.

- **Status:** Implemented (unverified)
- **Implemented:** `src/lib/assignmentsRepo.js` — `fetchAssignments`, `insertAssignment`, `updateAssignment`, `deleteAssignment`, `bulkInsertAssignments`. `localStorage` migration banner for existing users.
- **Verified:** Code confirmed present and wired into App.jsx correctly.
- **Outstanding:** Migration edge cases (duplicate detection, partial failures) not tested. No optimistic updates — all writes are server-confirmed.
- **Next step:** Test migration path with real local data on next available opportunity.

### 2D — Preferences & Sync Reliability

**Goal:** Reliable settings persistence; decide local vs cloud preferences; preserve across sign-in/out, refresh, session restore; resolve races between defaults, local and cloud settings.

- **Status:** Implemented (unverified in browser)
- **Implemented:** `src/lib/preferencesRepo.js` — `fetchPreferences`, `upsertPreferences`. `desktopNotificationsEnabled` is localStorage-only (excluded from Supabase sync). Sign-out reset preserves `desktopNotificationsEnabled` via functional update.
- **Verified:** Code of the preference-reset fix confirmed in `src/App.jsx`:
  ```js
  setSettings(prev => ({ ...DEFAULT_SETTINGS, desktopNotificationsEnabled: prev.desktopNotificationsEnabled }))
  ```
- **Outstanding:** Real browser test needed — enable notifications, refresh, sign out/in, confirm preference survives.
- **Next step:** Covered by Phase 3B manual test.

## Phase 3 — Notifications & Reminders

### 3A — In-App Reminders

**Goal:** Reminders derived from real assignment data; upcoming/overdue shown in-app; consistent with completion and due dates; no unnecessary duplicates.

- **Status:** Implemented (unverified)
- **Implemented:** `deriveReminders` in `src/lib/notifications.js` — 48-hour upcoming window, local-timezone YYYY-MM-DD comparison, excludes completed. Reminder bell in Shell. Tested by 4 unit tests.
- **Verified:** Logic confirmed by unit tests (due tomorrow → upcoming, due yesterday → overdue, completed → excluded, far future → excluded).
- **Outstanding:** Visual display of the bell/count not manually confirmed.
- **Next step:** Verify during Phase 3B browser test.

### 3B — Browser / OS Notifications

**Goal:** Permission requested appropriately; enable/disable toggle; detect new assignments needing reminders; notify for upcoming/overdue; don't fire for assignments existing at load; dedupe; handle user change, completion, permission denial, unavailable API; click navigates to the relevant view.

- **Status:** Verified (2026-10-12, user-confirmed)
- **Implemented:**
  - `src/lib/useDesktopNotifications.js` — seed-without-fire, hydration guard, per-user state isolation, dedup via sentRef, overdue-before-upcoming scan.
  - `src/App.jsx` — `assignmentsLoaded` flag, `notifTick` 5-minute interval, `reminders` useMemo, hook call before early returns.
  - `src/components/settings/SettingsView.jsx` — 4 permission states (unsupported/denied/default/granted), toggle, test button.
  - `src/lib/__tests__/useDesktopNotifications.test.js` — 12 tests covering all key invariants.
- **Verified (automated):** 12/12 tests pass, lint clean, build clean (2026-10-10). Diagnostic logs removed.
- **Verified (manual):** 2026-10-10 — new assignment due tomorrow fired a Windows notification once the in-app toggle was on. Root cause of the earlier "no notification" reports: the toggle had been stored as `false` (old sign-out bug) while the status tag still said "Allowed". The tag now reads "Disabled" when the toggle is off. Click → Assignments navigation and refresh/sign-out persistence not yet explicitly confirmed.
- **Outstanding:**
  - **Required:** On Windows in a real browser, enable notifications, grant permission, create a new pending assignment due tomorrow → notification must appear. Click it → must navigate to assignments view.
  - Preference must survive refresh and sign-out/sign-in.
  - Windows Focus Assist / notification throttling may suppress notifications even when permission is granted.
- **Next step:** Manual browser test. See instructions below.

#### How to manually test 3B

1. `npm run dev`
2. Sign in.
3. Go to Settings → Notifications. Grant permission and enable the toggle.
4. Refresh the page. Confirm the toggle is still enabled (preference survived).
5. Create a new assignment with a due date of tomorrow.
6. Confirm a Windows notification appears titled `Due soon: <your title>`.
7. Click the notification — confirm it navigates to the Assignments view.
8. Sign out, sign back in. Confirm no flood of notifications.
9. If no notification appears despite the toggle being on, check Windows Settings → System → Notifications and ensure both the browser app and Focus Assist are not blocking.

### 3C — Reliable Background Reminders

**Goal:** Reminders when the tab is inactive or closed where technically possible; handle scheduling, time zones, permission state, duplicate delivery, stale assignments; consider server-side delivery.

- **Status:** Verified (core flow) — deployed and manually tested 2026-10-12
- **Approach:** Web Push. pg_cron → `send-reminders` Edge Function every 15 min → web-push to each subscribed browser → service worker shows it. Full design, setup and test steps: `docs/PHASE-3C-SETUP.md`.
- **Implemented (2026-10-12):**
  - `supabase/migrations/003_push_grants.sql` — table GRANTs for `authenticated` / `service_role` (this project doesn't auto-grant API roles on SQL-created tables).
  - `supabase/migrations/002_push_subscriptions.sql` — `push_subscriptions` (RLS: own rows select/delete), `push_reminders_sent` (service-role only), `register_push_subscription()` RPC (validates endpoint, keys, time zone).
  - `supabase/functions/send-reminders/index.ts` — cron-secret auth, per-user time zone, dedup via sent log (key includes due date), prunes 404/410 endpoints, marks sent only after a browser accepts.
  - `supabase/functions/_shared/reminderSelection.js` — upcoming = today…now+48h; overdue = due yesterday only (no backlog flood); >3 reminders → one summary.
  - `public/sw.js` — shows push unless a JARVIS tab is visible; click focuses/opens JARVIS on Assignments.
  - `src/lib/pushSubscription.js`, `src/lib/usePushSubscription.js`, App wiring (sign-out removes subscription, `?view=` deep link, SW navigate message), Settings "Background Reminders" status row.
  - `scripts/setup-push-keys.mjs` — VAPID keys + cron secret written to gitignored files (`.env.local`, `supabase/functions/.env`). Keys generated 2026-10-12.
- **Verified (automated):** 37/37 tests (15 selection, 7 hook, 2 key decoding + existing 13), lint clean, build clean.
- **Deployed (2026-10-12):** migrations 002 + 003 run; secrets set; `send-reminders` deployed (`--no-verify-jwt`); pg_cron job `jarvis-send-reminders` (id 1) every 15 min. Smoke test: no secret → 401; with secret → 200.
- **Verified (manual, 2026-10-12):** JARVIS tab closed, browser running → triggered run returned `{"users":1,"sent":1}` and the Windows notification appeared (user-confirmed).
- **Outstanding:**
  - Verified 2026-10-12: a second run doesn't repeat the push (`sent: 0`).
  - Not yet explicitly checked: click → opens Assignments; toggle off / sign-out removes the `push_subscriptions` row; the scheduled (unattended) cron run.
  - Known gap: if a reminder's push lands while a JARVIS tab is visible, the service worker suppresses it but the server still marks it sent. Reminders for assignments created in-tab are covered by the in-tab hook; ones already in the window when the tab loaded only show in the in-app bell.
  - Browser fully closed is not covered (push TTL 6h) — that's Phase 5.
- **Next step:** Run the remaining checks opportunistically; move on to the RLS audit.

## Phase 4 — AI Assistant

**Goal:** Natural-language interface grounded in the user's real data: answer workload questions, summarize, prioritize, suggest study plans, break down large assignments. Later: conversational create/edit, multi-step planning, cross-service context, possibly voice.

**Engineering requirements:** controlled, explicit interfaces to authorized data · auth and data isolation enforced · no API keys in frontend · confirmation for consequential actions · distinguish verified data from AI suggestions · **not** a generic chatbot disconnected from the app.

- **Status:** Deferred — on hold by user decision (2026-10-12). Not removed; keep this plan intact.
- **Why deferred:** Requires a separate pay-as-you-go Anthropic API account (a Claude Pro/Max subscription can't power an app). The user doesn't want API billing for now. Nothing was built.
- **Notes for when it resumes:** API key stays server-side (Supabase Edge Function secret, never in the frontend); set a monthly spend cap in the Console. Rough cost estimate (2026-10-12, ~3K tokens in / short answer): Opus 5.5 ≈ 2¢/question, Sonnet 5.5 ≈ 1¢, Haiku 5.5 ≈ 0.05¢. Open choices: model; chat as a JARVIS page, a Quick Panel tab, or both.
- **Next step:** Only when the user says to resume.

## Phase 5 — Desktop Experience

### 5A — Quick Panel (in-app)

**Goal:** A compact, tabbed control panel for managing upcoming assignments at a glance, styled after a desktop-shell dashboard (reference: user-supplied screenshots, 2026-10-12 — tab row, large rounded tiles, ring gauges). Built as a self-contained React component inside the web app so 5B can reuse it unchanged as the desktop overlay.

**Tabs:**
- **Today** — summary tiles (due today · due this week · overdue) + assignments due today/tomorrow with one-click complete.
- **Upcoming** — next assignments in due-date order; complete, open/edit, jump to the full Assignments view.
- **Stats** — ring gauges: % completed this week, estimated hours due in the next 7 days, overdue count.
- **Quick add** — single-row add (title · course · due date) using the existing `addAssignment` path.

**Acceptance criteria:**
- Opens over the current view from a header button and a keyboard shortcut; closes with Esc or clicking outside.
- Reads the same `assignments` state and uses the existing CRUD handlers — no separate data path; changes show immediately everywhere.
- Loading, empty and error states; works at narrow widths; keyboard and screen-reader accessible.
- Matches the existing JARVIS theme (tokens from `src/styles/variables.css`), not a pasted-in second design system.
- Component has no web-only assumptions that would block hosting it in a Tauri window.
- Tests for tab content selection (today/upcoming/stats calculations) and quick add.

- **Status:** Implemented — automated checks passing, visually checked; user walkthrough outstanding
- **Decision (2026-10-12, user):** overlay on top of the app, opened from a header button / keyboard shortcut. The same component becomes the 5B desktop overlay window.
- **Implemented (2026-10-12):**
  - `src/lib/quickPanel.js` — pure data: overdue/today/tomorrow/upcoming/next-7-days, week completion (Mon–Sun), estimated hours left vs total (next 7 days), on-track ratio, due labels. Overdue derived from dates, not stored status.
  - `src/components/quickpanel/QuickPanel.jsx` — host-agnostic tabbed panel (Today tiles + lists, Upcoming, Stats rings, Quick add). Uses App's existing `toggleAssignment` / `addAssignment` (now returns success boolean).
  - `src/components/quickpanel/QuickPanelOverlay.jsx` — web host: backdrop, Esc / outside-click close, focus moved in, trapped, restored.
  - Header button in `TopBar`; Ctrl+Space toggles from anywhere while signed in.
  - Accessibility: tablist with arrow/Home/End keys, labelled row actions, aria-live add status, reduced-motion support; single-column layout under 600px.
- **Verified (automated):** 70/70 tests (incl. 6 data + 11 panel + 4 overlay), lint clean, build clean.
- **Verified (visual, 2026-10-12):** in Chrome against live data — header button opens it; Today/Stats/Quick add render correctly; Esc closes; Ctrl+Space reopens; no console errors. Quick add and complete were not exercised against live data.
- **Outstanding:** user walkthrough — add an assignment via Quick add, complete one from the panel, check narrow-window layout.
- **Next step:** User walkthrough; then 5B or Phase 4.

### 5B — Windows Desktop App

**Goal:** Package the web app for Windows (Tauri being evaluated); native OS notifications; background execution and startup behavior; more dependable reminders; preserve auth, sync and settings; safe updates. Later: persistent assistant UI, optional voice, system tray, configurable startup.

**Quick Panel overlay:** host the 5A panel in a frameless, transparent, always-on-top window toggled by a global shortcut (e.g. Ctrl+Space) from anywhere in Windows.

**Important:** browser notifications, Tauri desktop notifications and background-service reminders are different capabilities — implement and test each separately.

- **Status:** In progress — step 1 verified, step 2 built (awaiting user test), step 3 built 2026-10-30 (awaiting user test)
- **Steps:**
  1. **App shell** — Tauri v2 app (`src-tauri/`), id `com.jarvis.assistant`, NSIS installer target, JARVIS icon (`src-tauri/app-icon.svg` → `npx tauri icon`). Email+password login works in the app (own session, separate from the browser). Web Push reports "Browser only" in the app (`src/lib/platform.js`). **Verified 2026-10-12 (user):** signed in, assignments load, in-window Ctrl+Space panel works.
  2. **Floating Quick Panel + tray** — hidden `quickpanel` window (frameless, transparent, always-on-top, no taskbar entry) rendered by `QuickPanelWindow.jsx`; global Ctrl+Space (`tauri-plugin-global-shortcut`) toggles it at top-center; tray menu Open / Quick Panel / Quit; closing the main window hides to tray; main window refetches on focus and handles `jarvis:navigate`. **Built 2026-10-12** (cargo build clean; lint/tests/build pass). Not yet run by the user. Known limits: no auto-hide on blur (native date/select popups would trigger it); Ctrl+Space can be taken by another program (logged, tray still works).
  3. **Native notifications + start with Windows** — **built 2026-10-30** (branch `feat/desktop-autostart-notifications`, not merged). `tauri-plugin-notification` replaces the web Notification API in the app, so existing reminder/focus/test notifications become Windows toasts (app icon; the web icon is skipped via `src/lib/notify.js`, which all three call sites now use). Clicking a toast opens JARVIS; "Due soon"/"Overdue" toasts open Assignments (Rust `on_action` handler — only while the toast is on screen, not from Action Center). Settings → **Desktop App → Start with Windows** (`tauri-plugin-autostart`, off by default); a sign-in launch passes `--autostart` and stays in the tray (main window now starts hidden and is shown in setup otherwise). Toasts use the installed app's identity, so test with the installer, not `desktop:dev`. Background Web Push still reports "Browser only" in the app — the app's own 5-minute check covers reminders while it runs.
- **Dev setup (this machine):** Rust 1.99 (rustup, MSVC) + VS 2022 Build Tools (C++). Rust build output lives outside OneDrive via gitignored `src-tauri/.cargo/config.toml` → `%LOCALAPPDATA%\jarvis-build\cargo-target`. Run with `npm run desktop:dev` from a fresh terminal. The machine is often low on RAM (~2–3 GB free); Claude Code's background launches have been stopped by memory pressure, so the user runs the app themselves.
- **Next step:** User tests step 2 (tray, global Ctrl+Space from another app, panel edits reach the main window, close-to-tray).

### 5C — Quick Panel widgets (requested 2026-10-12)

User asked for more widgets after a desktop-customisation reel ("Hitodama"). Requested:

- **Focus timer** — Pomodoro-style; start per assignment/course; each session is logged for 5D study tracking. Feasible.
- **Today's schedule** — today's classes/events with now/next. **Blocker:** the schedule is still hard-coded sample data (`src/data/sampleData.js`, `TodaySchedule`) — needs a real, editable, cloud-saved schedule (new table + RLS + UI) first.
- **App times (screen time)** — today's top apps and time; shows 5D app-usage data. Desktop only.
- **Notifications feed** — mirror recent Windows notifications in the panel. **Research needed:** Windows' notification-listener API requires package identity (MSIX); the current NSIS build has none.
- **Instagram messages** — **not feasible as asked:** no API for personal-account DMs (Graph API messaging is business/creator accounts with Meta review); scraping or logging in as the user breaks Instagram's terms and risks the account. Only realistic route: Instagram notifications via the notifications feed above, if that research succeeds.

- **Status:** In progress — focus timer built (2026-10-12); today's schedule built (2026-10-31, awaiting migration 009 + user test); other widgets planned
- **Focus timer (built):** Quick Panel **Focus** tab (web overlay and desktop panel window) — pick assignment, 25/50 min, pause/resume/stop, countdown ring, automatic 5-min break, notification at phase end (if notifications enabled). State is timestamp-based in localStorage (`src/lib/focusTimer.js`, `useFocusTimer.js`) so it survives reloads and is shared by both desktop windows; App is the single owner of completion (logs + notifies once). Automated tests only; user test pending.
- **Real class schedule + today's schedule (built 2026-10-31):** migration `009_class_schedule.sql` — `class_meetings` (one row per weekly meeting: course, type lecture/lab/tutorial/seminar/other, ISO weekday, start/end time, room; RLS own rows; select/insert/update/delete grants). `src/lib/classSchedule.js` (pure: week grouping, today's classes with past/now/later, now/next, validation, 12-hour times), `src/lib/scheduleRepo.js`. New sidebar view **Schedule**: Mon–Fri columns (Sat/Sun only when used), today highlighted, course color swatches; **Add Class** picks several days at once (one row each); click a class to edit or delete it. Dashboard **Today's Schedule** now shows today's real classes (sample data and its fake tasks removed) with an empty state linking to Schedule. Quick Panel **Today** tab (web overlay + desktop window) shows "Now … until 11:25 AM" / "Next … 2:35 PM". Branch `feat/desktop-autostart-notifications`, not merged. Known limits: ~~no term start/end dates; no reading-week/holiday exceptions~~ (fixed 2026-11-12, see Term dates + days off); schedule-only courses don't get an automatic course color.
- **Next step:** User runs migration 009, adds classes (web version), checks Schedule, Dashboard and Quick Panel; then decide timetable import (below).

### 5D — Activity tracking (requested 2026-10-12)

User wants both:

1. **Study time & progress** — log focus sessions (from the 5C timer) and completed assignments per day: time per course, daily totals, streaks, weekly chart. Stored in Supabase (new table + RLS; re-run the RLS audit).
2. **App & website usage** — desktop app samples the foreground window every few seconds and totals time per app per day. Websites: without a browser extension only the browser window *title* is visible (e.g. "YouTube – Google Chrome"), so per-site totals are title-based. **Privacy:** usage data stays on this computer (local store, not Supabase) unless the user later opts in; clear on/off switch, pause, and delete-history controls; exclude private/incognito titles.

- **Status:** In progress — study tracking built (2026-10-12); app usage not started
- **Study tracking (built):** migration `005_focus_sessions.sql` (run 2026-10-12) — `focus_sessions` (RLS own rows; select/insert/delete only; client-generated id prevents double logging) + `assignments.completed_at` maintained by trigger (backfilled from `updated_at`). `src/lib/focusRepo.js` queues sessions locally and retries when offline. **Progress** view (sidebar): tiles (focus today, streak, last 7 days, completed), focus-per-day bar chart (single series in `--chart-1` #a0582a — validated with the dataviz palette checker; completed counts as a label row, no second axis; hover tooltip; table view), time per course. Automated tests only; user test pending.
- **Next step:** User test (start a focus session ≥1 min, stop, check Progress); then app & website usage (desktop).

## Phase 6 — External Integrations

- **Brightspace:** research the institution's APIs and auth; import assignments, due dates and courses; map to the internal model; handle duplicates and changes; clear errors; respect permissions, policy and API limits. Don't assume every Brightspace install exposes the same features.
- **Calendar:** research APIs/auth; show deadlines alongside events; optional sync; handle time zones, recurrence, duplicates, conflicts.
- **Other productivity services:** officially supported ones only, when they add real value.

- **Status:** In progress — Brightspace calendar-feed import built (2026-10-14), awaiting deploy + user test; Google Calendar export built (2026-10-29), awaiting setup + user test
- **Brightspace via calendar feed (built 2026-10-14):** Carleton gives students no API access, so JARVIS reads the user's private Brightspace calendar feed (Calendar → Subscribe → All Courses). The feed is live: every fetch reflects current Brightspace data.
  - **Feed contents (user's real feed, 2026-10-14):** 1,062 events since 2021. Only plain `<item> - Due` events are real deadlines; `- Available`, `- Availability Ends`, plain events and `… Special Access: … - Due` (other lab sections' dates — ~245 this term) are skipped. SYSC 2310 posts each assignment twice (assignment + "Place to upload…" dropbox, seconds apart) — merged by course + due day. Current term → 37 assignments (15 past, 22 upcoming).
  - **User decisions (2026-10-14):** skip CHEM 1101 lab for now (its real dates exist only as per-section Special Access entries; the feed doesn't say which section is the user's); import past items of the current term as completed; automatic sync + "Sync now".
  - **How:** migration `006_brightspace_feed.sql` — `brightspace_feeds` (one per user; feed URL is write-only from the browser via `set_brightspace_feed()` RPC + column-level grants; status readable), `brightspace_items` (feed uid → assignment; service role only; `assignment_id` goes NULL on delete so deleted items stay deleted), completed_at trigger accepts a supplied value on INSERT (past imports count on their due day, not today), pg_cron `jarvis-sync-brightspace` every 3 h. Edge Function `sync-brightspace` (cron secret → all feeds; user JWT → own feed, 15 s cooldown). Parsing/selection/sync planning in `supabase/functions/_shared/brightspaceFeed.js` (shared with Vitest). Settings → **Brightspace**: paste link (webcal:// accepted), Connect (saves + syncs), Sync now, Change link, Disconnect (keeps imported assignments). Re-sync only changes title/due date where Brightspace changed them, so the user's edits (priority, completed) are kept. Imported assignments store the due date (Ottawa time) plus "due 11:59 PM" and the Brightspace link in the description.
  - **Fixed 2026-10-16 — missing deadlines:** all Special Access entries were skipped, which dropped every ELEC 2501 lab report (its only due dates are Special Access) and the EHS Laboratory Safety Quiz. Now a Special Access due date is kept when it's the only one for that quiz/folder (matched by the `qi`/`db` id in the event link) and the item has no plain due date; quizzes/folders with several (CHEM per-section dates) are still skipped. Items outside a course keep their org unit name as the course. On the 2026-10-14 feed copy: 37 → 40 items. Needs `sync-brightspace` redeployed.
  - **Known limits:** time of day isn't a first-class field yet (JARVIS stores dates); items removed from Brightspace are left in JARVIS; course name is the code only (e.g. "SYSC 2310").
- **Google Calendar export (built 2026-10-29):** JARVIS → Google, one way.
  - **User decisions (2026-10-29):** one-way JARVIS → Google first; events go in a separate "JARVIS" calendar, not the primary one. Reading busy times from Google (the other half of two-way sync) comes later with the auto-scheduler.
  - **How:** OAuth scope `calendar.app.created` only (JARVIS can manage calendars it created, never the user's own events). Migration `008_google_calendar.sql`: `google_calendar_links` (one per user; refresh token + OAuth state server-only, browser reads status columns), pg_cron `jarvis-sync-google-calendar` hourly at :41. Edge Function `google-calendar`: `connect` (returns consent URL, one-use 10-min state), GET callback (code exchange, checks the scope was granted, creates the calendar, first sync, plain-text reply since Edge Functions can't serve HTML), `sync` (JWT or cron secret), `disconnect` (deletes the JARVIS calendar, revokes the token). Planning in `supabase/functions/_shared/googleCalendarSync.js` (shared with Vitest): all-day event per assignment on its due date, id derived from the assignment id (no mapping table), "COURSE · Title", ✓ when completed, course color mapped to Google's event colors, shown as free, no Google reminders; insert/update/delete by diffing the calendar; assignments due >120 days ago skipped; events JARVIS didn't create are never touched; deleted JARVIS calendar is recreated. The app requests a sync 4 s after any assignment write (`assignmentsRepo` → `requestGoogleCalendarSync`) and after a Brightspace sync. Settings → **Google Calendar**: Connect / Sync now / Disconnect. Desktop app opens Google sign-in in the system browser (`tauri-plugin-opener`). Setup: `docs/GOOGLE-CALENDAR-SETUP.md`.
  - **Google app stays in Testing (2026-10-30):** publishing needs a homepage + privacy policy URL, which JARVIS doesn't have until it's hosted (Phase 7). User added as test user; consequence: reconnect about every 7 days. Publish once hosted.
  - **Priority in Google (user decision 2026-10-30):** event color stays the course color; open assignments get a title marker, 🔴 high / 🟡 medium / none for low (completed: ✓ only).
  - **Known limits:** course color changes reach Google on the next hourly run or edit; times of day aren't exported (JARVIS stores dates); Outlook not started.
- **Next step:** Run migration 006, deploy `sync-brightspace`, user connects the feed and checks the imported list; then decide CHEM lab handling. Google Calendar: user does `docs/GOOGLE-CALENDAR-SETUP.md` (Google Cloud project, secrets, migration 008, deploy, rebuild desktop app) and runs its manual checklist. Outlook and other services remain not started.

## Phase 7 — Deployment, Reliability & Polish

**Goal:** Deployment strategy (Vercel/Cloudflare considered); production env vars and secret management; verify Supabase security rules and isolation; loading/empty/error states and network-failure recovery; responsive and accessible; performance; repeatable build/test/release; more tests; setup/deploy/troubleshooting docs; validate auth, sync, notifications and integrations in production-like conditions; consistent design across browser and desktop.

- **Status:** In progress — web version hosted on Vercel 2026-11-02 (personal use only until usage is confirmed normal after the Nov 9 Supabase billing reset)
- **Hosting (2026-11-02):** Vercel Hobby, project `jarvis`, https://jarvis-zeta-rosy-16.vercel.app. Deployed from the CLI as a prebuilt static site (`npm run build`, copy `dist/` to a folder named `jarvis`, `npx vercel deploy --prod --yes`) — no Git connection, nothing pushed, no env vars stored on Vercel (only the public Supabase URL/anon key and VAPID public key are baked into the build). Supabase redirect URL added by user 2026-11-02. Sign-up now passes `emailRedirectTo: window.location.origin` so confirmation links return to the site used (redeployed 2026-11-02).
- **Sign-up emails (2026-11-02):** Supabase's built-in email only reaches project team members (~2/hour), so friends' confirmation emails don't arrive. Workaround: confirm in SQL (`auth.users.email_confirmed_at`). Fix before inviting friends: custom SMTP (e.g. Gmail app password, entered by the user in the dashboard).
- **Usage hard rule (user, 2026-11-02):** never exceed a Supabase free-plan limit. At 80% of any limit (or if one is exceeded): pause the Supabase project, take the Vercel site offline, tell the user, then find the cause. Full rule in `CLAUDE.md`.
- **Install as an app (user decision 2026-11-02, option 2):** the hosted site is installable from Chrome/Edge (own window, taskbar/Start icon, always the latest deploy). `public/manifest.webmanifest` + `public/icons/` (from the Tauri icon), linked in `index.html`; `src/lib/installApp.js` captures `beforeinstallprompt` (imported in `main.jsx`); Settings → **Install JARVIS** (web only; desktop shows Start with Windows instead). Apple: iPhone/iPad via Safari Share → Add to Home Screen, Mac Safari File → Add to Dock (Settings shows these steps); iOS web push only works from the Home Screen app (iOS 16.4+). Phone-width layout not yet checked (only a 1024px breakpoint exists). Not in the installed web app: global Ctrl+Space, separate Quick Panel window, tray, Start with Windows. Desktop installer download on the site deferred until the Tauri auto-updater is added (an old unupdated build caused the Oct 2026 overrun) — and it's unsigned (SmartScreen warning).
- **Next step:** User tests sign-in on the hosted site; then homepage + privacy policy pages, then Google OAuth app publishing/review; friends only after usage is confirmed normal.

### Course color coding (requested 2026-10-14)

Each course gets its own color, shown as a small swatch next to the course name everywhere a course appears (Assignments, Calendar detail, Dashboard priority + upcoming, notification bell, Quick Panel in both web and desktop window) and as the bar color in Progress → time per course.

- **Status:** Built 2026-10-14 — awaiting migration 007 + user check
- **How:** `src/lib/courseColors.js` — fixed 8-color categorical palette (dataviz reference palette; validated against the card surface `#faf5ee`: CVD + normal-vision separation pass, 4 slots under 3:1 contrast so the color is never shown without the course name). New courses get the next free slot automatically; saved in `user_preferences.course_colors` (migration `007_course_colors.sql`) so a course keeps its color and web + desktop match. Course names are matched ignoring case/spaces ("SYSC2310" = "SYSC 2310"). Settings → **Courses** lets the user pick a different color. More than 8 courses: extras get no color rather than a repeat. "Reset Settings" keeps course colors.
- **Changed 2026-10-17 (user request):** Settings → Courses is now one compact "Change course color" row (course dropdown → palette for the chosen course) instead of a palette row per course. The Calendar detail panel's left bar uses the course color (priority color only for courses without one).
- **Next step:** User runs migration 007, checks colors; desktop app needs a rebuild to show them.

### Due times (requested 2026-10-31)

Assignments can be due at a time of day, not just on a date.

- **Status:** Built 2026-10-31 — migration 010 run and `sync-brightspace` + `google-calendar` redeployed (2026-10-31, smoke test 401 without auth); awaiting user test (web)
- **How:** migration `010_due_time.sql` adds `assignments.due_time` (TIME, NULL = due by end of day, as before) and `brightspace_items.synced_due_time`. `src/lib/dueTime.js`: `isPastDue` (timed items are overdue once their time passes, the same day), `compareDue` (date, then time, untimed last), `dueTimeSuffix`. Effective status, App create/edit/complete, Quick Panel lists (an item due earlier today whose time passed moves to Overdue), reminders (bell + desktop notifications) all use it. Optional **Due Time** field in the assignment form and a **Time** field in Quick add; quick add keeps typed times (`5pm`, `11:59pm`, `17:00`, `at 9am`, `noon`, `midnight` = 23:59) instead of dropping them. Times shown in Assignments, Dashboard Upcoming Deadlines, Calendar detail list, notification bell, Quick Panel rows and notification text. **Brightspace:** imports carry the real deadline time (Ottawa time, usually 11:59 PM); the first sync after migration 010 fills in times for earlier imports. **Google Calendar:** events stay all-day; "Due 5:00 PM" leads the event description.
- **Known limits:** background push reminders (`send-reminders`) still work by date; no time zone per assignment (local time).
- **Next step:** user tests on web; Brightspace "Sync now" should fill in times (usually 11:59 PM) on imported assignments.

### Request circuit breaker (requested 2026-11-01)

Supabase put the project on probation after the Oct 2026 overrun; a repeat must be impossible to miss and cheap.

- **Status:** Built 2026-11-01 (web version live via dev server; desktop app gets it on the next installer)
- **How:** `src/lib/requestGuard.js` wraps every Supabase request (REST, auth, Edge Functions) via `createClient(..., { global: { fetch } })` in `supabaseClient.js`. More than 150 requests in 60 s → all requests fail fast (no network) for 10 min; a second trip within an hour → paused until restart. App shows a banner (`jarvis:requests-paused` event). Normal use is a few requests a minute; a runaway loop now costs ~150 requests instead of millions. Settings footer shows "Web version / Desktop app · built <date>" (`__JARVIS_BUILD__` from `vite.config.js`) so an old installed build is visible.
- **Rule going forward:** after any fix that affects request volume, rebuild **and install** the desktop app, and check the build date in Settings.

### Calendar day view (requested 2026-11-01)

- **Status:** Built 2026-11-01; fixed 2026-11-02 (user: pop-up must open front-centre and close on any click outside) — now portalled to `<body>`, z-index above everything, closes on mouse-down outside the box; double-click no longer selects cell text. Awaiting user test (web)
- **User decisions (2026-11-01):** Calendar day cells; classes + deadlines timeline; pop-up over the page; single-click unchanged.
- **How:** double-click a day (or select it and press **Day view** in the side panel, for keyboard/touchpad) → `DayTimelineModal`: that day's classes in time order (biweekly ones only on their weeks via `classesOnDate`; current class marked on today), then assignments due by time (untimed = "End of day", overdue in red, completed struck through). ‹ › buttons and ←/→ keys step a day; Esc or clicking outside closes.

### Turned-off courses (requested 2026-11-02)

The user wants CHEM 1101 hidden (its Brightspace lab dates are per-section Special Access entries; see Phase 6 decision 2026-10-14) and a general way to turn off any course.

- **Status:** Built 2026-11-02 — migration 012 run 2026-11-02; awaiting redeploy of `google-calendar`, `send-reminders`, `sync-brightspace`, and user test
- **User decisions (2026-11-02):** hide everywhere (nothing deleted); the user types the course code.
- **How:** migration `012_hidden_courses.sql` (`user_preferences.hidden_courses TEXT[]`, ≤ 50). Shared `supabase/functions/_shared/hiddenCourses.js` (code normalization, case/space-insensitive match, filter). App filters assignments and classes before every view, reminder and notification; desktop Quick Panel window filters with the saved settings. Settings → **Turned-off Courses**: type a code → Turn off; chips with Turn on. Reset Settings keeps the list. Server: `google-calendar` drops events for hidden courses, `send-reminders` skips them, `sync-brightspace` neither imports nor updates them (catches up once turned back on).

### Carleton timetable import (requested 2026-10-31)

User idea: Carleton students (the user and, later, friends) import their timetable instead of typing each class.

- **Status:** Built 2026-11-01 — awaiting migration 011 + user test (web)
- **Source (user decision 2026-11-01):** the Carleton Central **registration worksheet** (one line per section: CRN, course, section, title, days, times, credits). Copy-paste from the browser; no Carleton login handled by JARVIS. Rooms and term dates aren't in it.
- **Every-other-week classes:** the worksheet doesn't show them; the weekly timetable does (a section present in some "Week Starting" weeks and missing in others). From the user's paste: **SYSC 2310 L2E** (Tue 8:35–11:25) is biweekly — present the week of Sep 20, 2026, absent the week before it.
- **How:** `src/lib/timetableImport.js` — `parseWorksheet` (tabs or runs of spaces; skips "Unscheduled" sections like COOP 1000; type from section code: A/B/C lecture, L… lab, CT/BT tutorial, B1 lab), `detectBiweekly` (compares the pasted "Week Starting" blocks; needs ≥2 weeks with classes; suggests an anchor date), `toMeetings` (one row per day, skips meetings already in the schedule). Migration `011_biweekly_classes.sql`: `class_meetings.week_anchor` (NULL = weekly). `meetsInWeekOf` hides biweekly classes in off weeks (Dashboard, Quick Panel now/next); the Schedule grid labels them "this week / next week, every other week". Schedule → **Import from Carleton Central**: paste box, preview (include/exclude, change type, every-other-week + date), Add. Add/Edit Class also has "Every other week".
- **Known limits:** a one-off gap (holiday) in the pasted weeks looks like a biweekly class — shown as a suggestion to confirm; no term end date, so classes repeat until deleted.
- **Next step:** user runs migration 011, imports their worksheet (+ two timetable weeks) on web.

### Term dates + days off (requested 2026-11-12)

Fixes two known limits of the class schedule: classes repeated forever, and reading week/holidays still showed classes.

- **Status:** Built 2026-11-12 — migration 013 run by user 2026-11-12; awaiting user test (web). (Preference saves send `class_breaks`, so any database without migration 013 rejects them.)
- **How:** migration `013_term_dates_breaks.sql` adds `class_meetings.starts_on` / `ends_on` (DATE, NULL = open-ended; check ends ≥ starts) and `user_preferences.class_breaks` (JSONB array of `{label, start, end}`, ≤ 30). `classSchedule.js`: `inTerm`, `termState`, `breakOn`, `sortBreaks`, `validateBreak`, `formatDateRange`; `classesOnDate` / `todaysClasses` / `nowAndNext` take `breaks` and drop classes outside their term or on a day off. Schedule page → new **Term** box (first/last day → "Apply to all classes", one request via `setTermForAllClasses`) and **Days off** box (name, from, optional to; chips with remove; "No classes today · Reading week" when one is active). Add/Edit Class has optional **First class / Last class**; class cards outside their term are dimmed with "starts Jan 6" / "ended Dec 8". Import has optional term dates applied to every imported class. Dashboard Today's Schedule and Calendar day view say "No classes today · <name>" on a day off; Quick Panel now/next (web overlay + desktop window, via shared saved settings) skips days off and out-of-term classes. Reset Settings keeps days off.
- **Request volume:** no new polling or fetches. Days off save with preferences only when the user adds/removes one; "Apply to all classes" is one update per click.
- **Known limits:** days off apply to all classes (no single-class cancellation yet); no Carleton term-date presets (user enters them).
- **Next step:** user runs migration 013, sets the term + reading week/holidays on the web Schedule page, checks Dashboard/Calendar/Quick Panel on a day off.

### Weekly learning list + app blocking (requested 2026-11-12)

User idea: each week, a list of things to learn and things you didn't understand in class. If the list isn't finished by the end of the week, JARVIS blocks Instagram and YouTube on the user's phone and computer until it is.

- **Status:** Idea recorded; open decisions below.
- **Part 1, weekly list (buildable now, web + desktop):** items per week (text, optional course, "didn't understand in class" vs "to learn", done), a deadline (e.g. Sunday 11:59 PM), carry-over of unfinished items. Likely a new table + RLS, a Schedule/Dashboard section and a Quick Panel line.
- **Part 2, computer blocking (Tauri desktop app):** realistic options: (a) edit the Windows `hosts` file to point instagram.com / youtube.com nowhere (works in every browser, but needs admin rights — a one-time elevated helper or a UAC prompt each time); (b) close the Instagram/YouTube desktop apps if running. Only works while JARVIS is installed and running; the user can always uninstall/edit hosts (self-control tool, not a lock).
- **Part 3, phone blocking:** needs a native phone app (Expo is planned but not started). **iPhone:** Apple's Screen Time API (FamilyControls / ManagedSettings) — requires a native app, the Family Controls entitlement approved by Apple, and a paid developer account ($99/yr) to install outside a dev build. **Android:** an accessibility service or local VPN blocker in a native app (Play Store reviews accessibility use). A web page/PWA can't block other apps. Interim option without a phone app: none fully automatic.
- **User decisions (2026-11-12):** finished = the user checks items off (self-control tool, no proof); due **Sunday 11:59 PM** (week = Mon–Sun); only **finishing the list** unblocks (no timeout, no emergency unlock); **list first**, Windows blocking next, phone once there's a phone app.
- **Still open:** whether friends would use it (affects the phone route).
- **Part 1 built 2026-11-12 — migration 014 run by user 2026-11-12; awaiting user test (web):** migration `014_learning_items.sql` (`learning_items`: week_start = Monday (checked), text ≤ 300, kind `learn`/`confused`, course, done/done_at; RLS own rows; grants). `src/lib/learningList.js` (Monday weeks, Sunday 11:59 PM deadline, `learningStatus` → this week / overdue / `wouldBlock` = the future blocking trigger, days left), `src/lib/learningRepo.js`. New sidebar view **Learning**: this week's list with progress ("1 / 2 done", "All done"), deadline + days left, add box (text, "To learn" / "Didn't get it in class", optional course); check off or delete this week's items; **Unfinished from earlier weeks** box (red) — those can only be checked off, not deleted (only finishing unblocks). Hidden courses' items are hidden too. Request volume: one select on sign-in (unfinished items + last 8 weeks of finished ones), one write per user action.
- **Known limits (Part 1):** no blocking yet (Part 2); can't edit an item's text (delete + re-add); items can't be added to next week; not shown on the Dashboard or Quick Panel yet.
- **Part 2 built 2026-11-12 — Windows blocking (desktop app), awaiting installer build + user test:** `src-tauri/blocker/` scripts bundled as resources. Settings → **Instagram & YouTube Blocking** → "Set up blocking" runs `install-blocker.ps1` elevated once (UAC): copies `sync-block.ps1` to `%ProgramData%\JARVIS\blocker` (ACL: SYSTEM/Admins write, Users read), makes `%ProgramData%\JARVIS\blocker-request` (Users modify) and registers the **JARVIS Blocker** scheduled task (SYSTEM, at startup + every minute). The task rewrites a marked section of the hosts file (`0.0.0.0` + `::` for instagram.com, youtube.com, youtu.be, youtubei.googleapis.com, youtube-nocookie.com and their www/m/i/l/music subdomains) to match `request.txt` ("on"/"off") and flushes DNS on change. The domain list lives only in the admin-only script, so the user-writable request file can't block or redirect anything else (tested: junk content = off). Rust `src-tauri/src/blocker.rs`: `blocker_status`, `blocker_set_requested`, `blocker_install`, `blocker_uninstall` (refused while blocking is requested). App (`appBlocker.js`): once learning items have loaded for the signed-in user, `learningStatus(...).wouldBlock` → request on/off (re-checked every 5 min, so Monday's block starts by ~12:05 AM; sign-out or a failed load never unblocks; turning a course off doesn't unblock). Desktop focus refetch (30 s throttle) now also refetches learning items, so items checked off on the web unblock the computer. Learning page explains the block when set up.
- **Request volume (Part 2):** blocking itself is local (no Supabase). +1 learning-items request per desktop window focus, at most every 30 s.
- **Known limits (Part 2):** only browsers that use the Windows hosts file (Chrome, Edge; Firefox with DNS-over-HTTPS may ignore it); a YouTube/Instagram tab already open may keep working until reloaded; up to 1 min delay after a change; an admin can remove the task or edit hosts (self-control tool); Windows Defender may flag hosts changes (check after setup). Phone blocking (Part 3) not started.
- **Next step:** user builds + installs the desktop app (`npm run desktop:build`), sets up blocking in Settings, tests on/off (see session log), then checks Chrome/Edge are blocked.

### Focus stopwatch + Instagram stop with a quote (requested 2026-11-15)

User idea: a timer that stops when you go to Instagram and shows a motivational quote; also a stopwatch mode. Built on the existing 5C focus timer rather than a new timer.

- **Built 2026-11-15 — awaiting user test:**
  - **Stopwatch (web + desktop):** Quick Panel → Focus → **Stopwatch** chip next to 25/50 min. Counts up (h:mm:ss; ring fills once per hour), pause/resume/stop like the timer, logged to `focus_sessions` like any session (≥1 min), no break afterwards. Capped at 8 h (`STOPWATCH_MAX_HOURS`) so a forgotten stopwatch stops itself, logs, and notifies. `focusTimer.js` (`stopwatch` flag), `useFocusTimer.js` (`elapsed`).
  - **Instagram detection (desktop app only):** `src-tauri/src/distraction.rs` — while a focus timer/stopwatch is running (not paused, not a break), a background thread checks the foreground window title every 2 s (Win32 `GetForegroundWindow`/`GetWindowTextW`, `windows-sys`); a title containing "instagram" (browser tab in front, or the Instagram app) from another process emits `jarvis:distraction` once. App (`src/lib/distractionGuard.js`) stops the session (logs it if ≥1 min), brings JARVIS forward with a quote dialog (`src/components/focus/DistractionQuote.jsx`: quote, time focused, **Back to work** restarts the same kind of session, Close) and also toasts the quote (Windows can refuse to bring a background app to the front).
- **Request volume:** none added — detection is local; the stop logs one session as before.
- **Fix 2026-11-15 (user report: flagged without Instagram open):** the first build matched any window title containing "instagram" — it fired on the Windows Terminal titled "Jarvis Instagram timer". Now it counts only browsers (chrome/msedge/firefox/brave/opera/vivaldi/arc/chromium, by process file name via `QueryFullProcessImageNameW`) whose title mentions Instagram, or a window titled exactly "Instagram" / "(N) Instagram" (the app). Regression tests in `distraction.rs`. Installer rebuilt + installed 4:36 PM.
- **Known limits:** a web page can't see other tabs/apps, so detection works only in the desktop app (the stopwatch works everywhere); only the window in front counts (Instagram in a background tab isn't detected); a browser page that merely mentions "Instagram" in its title (e.g. an article) also triggers it; other browsers need adding to the list.
- **Next step:** user tests the stopwatch on the web; builds the installer (`npm run desktop:build`) to test the Instagram stop.

### Learned time estimates (requested 2026-10-29)

JARVIS learns how long the user's tasks actually take and suggests a time estimate for new ones, e.g. "ELEC 2501 labs take you about 3 h".

- **Status:** Not started
- **Idea:** `focus_sessions` already records focus time per assignment (`assignment_id`), and assignments have an `estimated_hours` field. Compare logged time with estimates per course / assignment type, then pre-fill or suggest the estimate when an assignment is added. Rule-based (averages/medians), no AI API.
- **Open decisions:** how to group similar tasks (course, title keywords like "Lab"/"Quiz", Brightspace type); minimum history before suggesting; show as suggestion vs auto-fill.
- **Unlocks:** the "ahead or behind" workload meter and the auto-scheduler from the feature research below.

### Feature ideas from research (2026-10-29)

Five research agents compared student planners (My Study Life, Power Planner, Shovel, iStudiez…), productivity/focus apps (Todoist, TickTick, Forest, Structured…) and student discussions. Ranked candidates, none agreed yet except where noted:

1. Grade tracking + "what do I need on the final" calculator (weighted categories, GPA, what-if)
2. Natural-language quick add in the Quick Panel ("essay due fri ELEC") — **built 2026-10-29, kept by user 2026-10-30**. `src/lib/quickAddParser.js` (rule-based: dates incl. weekdays/"next fri"/"in 2 weeks"/"nov 12"/"11/12", known-course matching incl. subject alone, `!high`/`p1`/"urgent"/trailing "high", estimates `2h`/`90m`, "… called/titled X" phrasing, leading "add", "for" before a date; times dropped since dates only); Quick add tab has a "Type it" line that fills the fields live (hand-edited fields stick) + an Estimate field. `!high`/`!low`/`!!` typed in a plain Title box (Quick add or Assignments form) also sets the priority.
3. Exams as their own type, with countdown + backward study plan
4. Overdue triage ("reschedule these") instead of a growing overdue pile
5. Daily "due tomorrow" summary + reminders that repeat until done
6. Subtasks + time estimates per assignment (see Learned time estimates)
7. "Ahead or behind" workload meter / busy-week warnings
8. Rule-based auto-scheduler that places work blocks in free time (needs the class schedule + Google busy times)
9. Google Calendar export — **agreed and built 2026-10-29** (Phase 6)
10. Recurring tasks ("every Monday")

Later/polish: class schedule fields (room, office hours, A/B weeks, terms), focus timer per-course tags + blocking, gentle streaks, daily plan/review ritual, data export, attachments. Hard for now: two-way calendar sync, sharing with classmates, AI syllabus import.

---

## Immediate priority

1. Phase 5A Quick Panel — user walkthrough.
2. Phase 5B step 2 — user test (tray, global Ctrl+Space, close-to-tray).
3. Then 5C focus timer + 5D study tracking; then real editable schedule (unblocks "Today's schedule"); then 5D app usage + "app times" widget; 5B step 3 (native notifications) fits in between as needed.
4. Phase 6 Brightspace via calendar feed — built 2026-10-14; deploy + user test next (Carleton has no student API access; calendar feed route confirmed on Carleton's student guide).
5. Remaining 3C spot-checks (see 3C Outstanding).
6. Google Calendar export — built 2026-10-29; user setup + manual checklist next (`docs/GOOGLE-CALENDAR-SETUP.md`).
- Phase 4 (AI) is **deferred** by user decision — don't start it unless asked.

## Session log

| Date | What was done | Verified? | Next |
|------|---------------|-----------|------|
| 2026-12-01 | Assignments tabs reordered to Upcoming (default) · Overdue · Completed · All; Dashboard "View overdue" and bell overdue items now open the Overdue tab (was All). | Automated (300/300, lint, build); not checked in a browser | User checks on web |
| 2026-11-15 | Focus stopwatch mode (8 h cap, no break) + desktop Instagram detection during focus: stops the session, quote dialog + toast. | Automated (297/297, lint, build, cargo test) | User tests stopwatch on web; builds installer to test Instagram stop |
| 2026-11-12 (night) | Committed all work (`e053d4c`). Learning list Part 2: Windows Instagram/YouTube blocking — hosts-file sync script + SYSTEM scheduled task (one-time UAC setup), Rust commands, Settings section, App trigger from overdue learning items. | Automated (292/292, lint, build, cargo check); sync script tested on temp hosts files (9 checks) | User builds installer, sets up, tests by writing `on`/`off` to the request file |
| 2026-11-12 (evening) | User ran migrations 013 + 014. Leak check on localhost: 7 Supabase requests on load, 0 in 60 s idle, 0 when switching to Learning/Schedule/Dashboard. Supabase usage Nov 9 cycle: egress 0.002/5 GB, logs 0.003/1 GB, DB 0.031/0.5 GB, 479 function calls, 1 MAU (normal). | Network log + Usage page | Commit; pick next step |
| 2026-11-12 (later) | New idea recorded: weekly learning list + Instagram/YouTube blocking (user decisions: self check-off, due Sun 11:59 PM, only finishing unblocks, list first). Built Part 1: migration 014 `learning_items`, Learning view, overdue carry-over. | Automated (287/287, lint, build) | User runs migration 014, tests on web; then Windows blocking |
| 2026-11-12 | Class schedule term dates (per class + "apply to all") and days off (reading week/holidays; migration 013) in Schedule, Add/Edit Class, Import, Dashboard, Calendar day view and Quick Panel. | Automated (273/273, lint, build) | User runs migration 013, tests on web |
| 2026-11-02 (later) | Hosted site installable as an app (manifest, icons, Settings → Install JARVIS); sign-up confirmation links return to the hosted site | Automated (262/262, lint, build); manifest served | User installs from Chrome/Edge |
| 2026-11-02 | Phase 7: web version deployed to Vercel (https://jarvis-zeta-rosy-16.vercel.app), static prebuilt, no Git | Site returns 200 | User adds Supabase redirect URL, tests sign-in |
| 2026-11-02 | Turned-off courses (Settings; hidden everywhere incl. Google, push reminders, Brightspace imports; migration 012). Calendar day view pop-up fixed to open front-centre over the whole window and close on any outside click. | Automated (260/260, lint, build) | User runs migration 012; approve redeploy of 3 functions; test on web |
| 2026-11-01 (later) | Request circuit breaker on all Supabase requests (150/min → pause; banner) + build date in Settings, after Supabase probation. Calendar day view (double-click a day → classes + due times pop-up). | Automated (252/252, lint, build) | User tests on web (localhost:5173 running); rebuild + install desktop app to get the breaker there |
| 2026-11-01 | Carleton timetable import from the registration worksheet (+ biweekly detection from pasted timetable weeks), every-other-week classes (migration 011) in Schedule, Dashboard and Quick Panel. Told the user SYSC 2310 L2E is the biweekly lab. | Automated (242/242, lint, build) | User runs migration 011 and tries the import on web |
| 2026-11-01 | User confirmed Supabase usage stopped growing after the old Oct 29 desktop build was replaced. | User: usage flat | Watch the Nov 1 bar stays small; cycle resets Nov 9 |
| 2026-10-31 (evening) | Due times: migration 010, `dueTime` through status/overdue/sorting/display, form + Quick add fields, quick-add parser keeps times, Brightspace imports real times (backfills old imports), Google description shows the time. | Automated (219/219, lint, build) | User runs migration 010, tests on web; approve redeploy of `sync-brightspace` + `google-calendar` |
| 2026-10-31 (later) | **Quota overrun continued** (egress 17.5 GB, logs 15.7 GB; 8.3 GB PostgREST on Oct 31 alone). Cause: the fixed installer was never installed — the installed `jarvis.exe` was the Oct 29 build with the preference-save loop, running since Oct 30 2:22 PM. Stopped it and installed the Oct 30 12:15 PM build (has the loop fix; not today's features). 5 audit agents (App effects, Quick Panel/cross-window, repos/push/integrations, views/polling, server/cron) found no other loop. Desktop focus refetch of assignments now throttled to once per 30 s. | Installed exe date + shortcuts checked; automated 207/207, lint | Confirm the Oct 31 egress bar stops growing and Nov 1 is near zero; rebuild installer with today's work when memory allows |
| 2026-10-31 | Real class schedule: migration 009 `class_meetings`, Schedule view (week grid, add/edit/delete, several days at once), Dashboard Today's Schedule from real classes (sample schedule removed), Quick Panel now/next class line. Logged the user's Carleton timetable import idea (needs a sample). User prefers testing in the web version. | Automated (207/207, lint, build) | User runs migration 009 and tests on web; send a timetable sample for import |
| 2026-10-30 (evening) | Phase 5B step 3: native Windows toasts (tauri-plugin-notification; click opens JARVIS, reminder toasts open Assignments) + Settings → Desktop App → Start with Windows (tauri-plugin-autostart, off by default, starts in tray). Shared `src/lib/notify.js`. Branch `feat/desktop-autostart-notifications`, not merged. | Automated (194/194, lint, build, cargo) | User installs, tests toggle + Settings → Test toast + reboot; then real class schedule |
| 2026-10-30 (later) | Google Calendar connected and working (user saw events appear). User kept quick add: committed, plus "called X" phrasing and `!high` in plain Title boxes. Google events get 🔴/🟡 priority markers; `google-calendar` redeployed. Installer rebuilt. | Automated (191/191, lint) + user: event appeared in Google | User installs, tests quick add + priority markers; finish Google checklist (move/complete/delete) |
| 2026-10-30 | **Supabase over free-plan quota** (egress 6.5/5 GB, log ingestion 6.3/1 GB; ~5–6 M requests, 1 user). Cause: `ensureCourseColors` returned a new object when all 8 palette slots were taken and the user has >8 courses, so App's course-color effect re-saved preferences endlessly while the app was open (desktop app runs 24/7 in the tray; window-focus refetch restarted it). Fixed: return the same map when nothing was assigned + regression test; `updateSettings` skips no-op patches (cloud save guard); Settings notification-permission row keeps its own state (it relied on a no-op patch to re-render). 5 audit agents found no other loop; a verifier agent confirmed the fix. Google Cloud set up (project, Calendar API, consent screen, scope, client, user as test user; app stays in Testing). Google secrets pushed to Supabase. Installer rebuilt with fix + Google (without quick add). | Automated (180/180, lint) + agent review | User installs the fixed app; watch Supabase usage stop growing; then deploy `google-calendar` + migration 008 |
| 2026-10-29 (later) | Self-review of Google Calendar code (Connect button no longer locks while waiting); committed `e30cb8e`; desktop installer rebuilt with it. Built natural-language quick add on `feat/quick-add` (uncommitted for user review); demo recorded in Chrome (preview only, nothing saved). | Automated (179/179, lint, build) + visual in Chrome | User decides keep/remove quick add; Google setup |
| 2026-10-29 | Committed Oct 14–17 work (`e9f7666`, branch `feat/brightspace-course-colors`) and rebuilt the desktop installer. Feature research (5 agents) recorded under "Feature ideas from research"; user picked Google Calendar export (one-way, separate JARVIS calendar) and asked for learned time estimates (recorded). Built Google Calendar export on branch `feat/google-calendar`: migration 008, `google-calendar` Edge Function, shared planner, Settings section, auto-sync after edits, `tauri-plugin-opener`, setup doc. | Automated (135/135, lint, build, cargo check, deno check) | User does Google Cloud setup + migration 008 + deploy, runs checklist |
| 2026-10-17 | Desktop app is single-instance (`tauri-plugin-single-instance`; a second launch focuses the running app instead of adding a second tray icon). Compact course-color picker in Settings; Calendar detail bar uses course color. Brightspace "missing courses": on the Oct 14 feed copy every real due date is imported (CHEM per-section dates skipped by decision, MATH 1005 has no due dates, CTTC only workshops); Brightspace shows events on Oct 15/16/27/29 not in that copy. | Automated (119/119, lint, build, cargo check) | Rebuild desktop app and check one tray icon; user checks Settings → Courses; get a fresh feed copy to diagnose the new Brightspace events |
| 2026-10-16 | Fixed "Could not save preferences" (updateSettings read `next` from a deferred setSettings updater). Brightspace import now keeps single Special Access due dates (ELEC 2501 labs, EHS safety quiz). | Automated (feed tests 18/18, lint) + parser on the real feed | Redeploy `sync-brightspace`, user checks ELEC items |
| 2026-10-14 | Course color coding (migration 007, Settings → Courses, swatches across views). Migration 006 run + `sync-brightspace` deployed by user. | Automated (115/115, lint, build) | User runs migration 007, checks colors |
| 2026-10-14 | Phase 6 Brightspace calendar-feed import built (migration 006, `sync-brightspace` Edge Function, shared parser, Settings section). Analysed the user's real feed. | Automated (108/108, lint, build) + parser run on the real feed | Run migration 006, deploy function, user connects feed |
| 2026-10-13 | First release build of the 5B desktop app: `npm run desktop:build` → `%LOCALAPPDATA%\jarvis-build\cargo-target\release\bundle\nsis\JARVIS_0.1.0_x64-setup.exe` (2 MB; first build ~5 min, NSIS auto-downloaded). Release build bundles `dist/`, so the installed app needs no dev server. | Build succeeded; install not yet confirmed | User installs, pins to taskbar, tests step 2 |
| 2026-10-12 | 3B marked verified (user-confirmed). Built and deployed Phase 3C Web Push (incl. migration 003 grants fix): migration 002, `send-reminders` Edge Function, shared selection logic, service worker, subscription hook, Settings status row, key setup script, setup doc. VAPID keys generated locally. | Automated (37/37, lint, build) + manual: background push delivered with tab closed | RLS audit, then Phase 4 |
| 2026-10-12 | Built Phase 5A Quick Panel (overlay; Ctrl+Space). Found pre-existing Dashboard overdue bug (stored status never ages). | Automated (61/61) + visual in Chrome | User walkthrough |
| 2026-10-12 | 5C focus timer + 5D study tracking (focus_sessions, completed_at trigger, Progress view). Migration 005 run by user. | Automated (94/94) | User tests Focus tab + Progress |
| 2026-10-12 | Phase 5B steps 1–2: Tauri app shell (verified by user), floating Quick Panel window + global Ctrl+Space + tray (built). Added 5C widgets and 5D activity tracking from user requests (Instagram DMs recorded as not feasible). | Step 1 manual; step 2 automated only | User tests step 2 |
| 2026-10-12 | Phase 4 (AI) deferred by user — no API billing for now; plan kept. | — | Pick 5B or 6 |
| 2026-10-12 | Fixed stale overdue status across views (effective status derived from due date) + Dashboard week/tag date math. | Automated (70/70) + Chrome, live data | — |
| 2026-10-12 | RLS audit of live DB: all tables RLS-on and owner-scoped; revoked unused TRUNCATE/TRIGGER/REFERENCES from anon/authenticated (migration 004). 3C dedup confirmed (second run sent 0). | Manual (SQL audit) | Phase 5A Quick Panel |
| 2026-10-12 | Planned Phase 5A Quick Panel from user's desktop-dashboard screenshots; split Phase 5 into 5A (in-app panel) and 5B (Windows app + overlay). | — | Decide overlay vs. Dashboard |
| 2026-10-10 (late) | Diagnosed 3B: toggle stored `false`. `loadSettings()` auto-enables when permission is granted and no preference is stored; status tag shows Disabled/Allowed based on the toggle; notification icon → `favicon.svg`; diagnostic logs removed. Manual test: notification fired. Note: three stale dev servers were running on ports 5173–5175 (each a separate origin with its own settings). | Manual (firing) + automated | Confirm click navigation + persistence; RLS audit; Phase 4 scoping |
| 2026-10-10 | Roadmap and CLAUDE.md created. Repo inspected: all commits present (`d5351be`, `aa24c1e`, `2081076`, `6f3a625`). Vitest pool changed to `vmThreads` for Windows stability. Diagnostic console.logs removed. 12/12 tests pass, lint clean, build clean. | Automated only | Manual Phase 3B browser test |
