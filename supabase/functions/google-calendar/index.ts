// google-calendar — Phase 6 Google Calendar export (JARVIS → Google).
//
// Callers:
// - Settings → Connect (user JWT, action "connect") → returns Google's
//   consent URL. Google then sends the browser back here (GET ?code&state),
//   which stores the refresh token, creates the "JARVIS" calendar and syncs.
// - The app after assignment changes / "Sync now" (user JWT, action "sync").
// - pg_cron every hour (x-cron-secret header, action "sync") → every link.
// - Settings → Disconnect (user JWT, action "disconnect") → removes the
//   JARVIS calendar from Google, revokes access, deletes the link.
//
// Scope: calendar.app.created — JARVIS can only touch calendars it created,
// never the user's own events. Refresh tokens are never logged or returned.
// Deploy with --no-verify-jwt: the OAuth callback carries no JWT, and the
// function checks the JWT or cron secret itself.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { planCalendarSync } from '../_shared/googleCalendarSync.js'
import { withoutHiddenCourses } from '../_shared/hiddenCourses.js'

const SUPABASE_URL         = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY     = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET          = Deno.env.get('CRON_SECRET') ?? ''
const GOOGLE_CLIENT_ID     = Deno.env.get('GOOGLE_CLIENT_ID') ?? ''
const GOOGLE_CLIENT_SECRET = Deno.env.get('GOOGLE_CLIENT_SECRET') ?? ''

const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/google-calendar`
const SCOPE        = 'https://www.googleapis.com/auth/calendar.app.created'
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3'
const STATE_TTL_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 20_000

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

type Link = {
  user_id: string
  refresh_token: string | null
  calendar_id: string | null
  time_zone: string
}

type SyncResult = { added: number; updated: number; removed: number; total: number }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

// Edge Functions can't serve HTML (GET text/html is rewritten to text/plain),
// so the OAuth callback answers with a plain sentence.
function text(body: string, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

function secretMatches(given: string | null): boolean {
  if (!CRON_SECRET || !given || given.length !== CRON_SECRET.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ CRON_SECRET.charCodeAt(i)
  return diff === 0
}

/** Shown to the user as-is. */
class LinkError extends Error {}
/** Google no longer accepts the refresh token: the user must reconnect. */
class RevokedError extends LinkError {}

function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

function todayIn(timeZone: string) {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date())
}

// ── Google OAuth ──────────────────────────────────────────────────────────

async function tokenRequest(params: Record<string, string>) {
  let res: Response
  try {
    res = await fetch('https://oauth2.googleapis.com/token', {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:    new URLSearchParams({
        client_id:     GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        ...params,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch {
    throw new LinkError('Could not reach Google. JARVIS will retry.')
  }
  const body = await res.json().catch(() => ({}))
  if (body.error === 'invalid_grant') {
    throw new RevokedError('Google access expired or was removed. Connect again.')
  }
  if (!res.ok) throw new Error(`token endpoint ${res.status}: ${body.error ?? 'unknown'}`)
  return body
}

async function accessToken(link: Link): Promise<string> {
  if (!link.refresh_token) throw new RevokedError('Google Calendar is not connected.')
  const body = await tokenRequest({ grant_type: 'refresh_token', refresh_token: link.refresh_token })
  return body.access_token
}

// ── Google Calendar API ───────────────────────────────────────────────────

async function gcal(token: string, method: string, path: string, body?: unknown) {
  let res: Response
  try {
    res = await fetch(`${CALENDAR_API}${path}`, {
      method,
      headers: {
        Authorization:  `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body:   body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch {
    throw new LinkError('Could not reach Google Calendar. JARVIS will retry.')
  }
  if (res.status === 401) throw new RevokedError('Google access expired or was removed. Connect again.')
  return res
}

async function createCalendar(token: string, timeZone: string): Promise<string> {
  const res = await gcal(token, 'POST', '/calendars', {
    summary:     'JARVIS',
    description: 'Assignments and due dates from JARVIS. Managed by JARVIS: edit them there.',
    timeZone,
  })
  if (!res.ok) throw new Error(`create calendar ${res.status}`)
  return (await res.json()).id
}

/** Every event in the calendar, or null when the calendar no longer exists. */
async function listEvents(token: string, calendarId: string) {
  const events = []
  let pageToken = ''
  do {
    const q = new URLSearchParams({
      maxResults: '2500',
      showDeleted: 'false',
      fields: 'nextPageToken,items(id,summary,description,start,end,colorId,transparency)',
    })
    if (pageToken) q.set('pageToken', pageToken)
    const res = await gcal(token, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${q}`)
    if (res.status === 404 || res.status === 410) return null
    if (!res.ok) throw new Error(`list events ${res.status}`)
    const page = await res.json()
    events.push(...(page.items ?? []))
    pageToken = page.nextPageToken ?? ''
  } while (pageToken)
  return events
}

async function putEvent(token: string, calendarId: string, event: { id: string }, isNew: boolean) {
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`
  if (isNew) {
    const res = await gcal(token, 'POST', base, event)
    if (res.ok) return
    // 409: an event with this id was deleted earlier (Google keeps the id).
    // Bring it back by updating it instead.
    if (res.status !== 409) throw new Error(`insert event ${res.status}`)
  }
  const res = await gcal(token, 'PUT', `${base}/${event.id}`, { ...event, status: 'confirmed' })
  if (!res.ok) throw new Error(`update event ${res.status}`)
}

async function deleteEvent(token: string, calendarId: string, eventId: string) {
  const res = await gcal(token, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${eventId}`)
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`delete event ${res.status}`)
}

// ── Sync ──────────────────────────────────────────────────────────────────

async function syncLink(db: SupabaseClient, link: Link): Promise<SyncResult> {
  const token = await accessToken(link)

  const [{ data: assignments, error: aErr }, { data: prefs }] = await Promise.all([
    db.from('assignments')
      .select('id, title, course, due_date, due_time, status, priority, description')
      .eq('user_id', link.user_id),
    db.from('user_preferences')
      .select('course_colors, hidden_courses')
      .eq('user_id', link.user_id)
      .maybeSingle(),
  ])
  if (aErr) throw new Error(`assignments: ${aErr.message}`)

  let calendarId = link.calendar_id
  let events = calendarId ? await listEvents(token, calendarId) : null
  if (events === null) {
    // First sync, or the user deleted the JARVIS calendar in Google.
    calendarId = await createCalendar(token, link.time_zone)
    const { error } = await db
      .from('google_calendar_links')
      .update({ calendar_id: calendarId, updated_at: new Date().toISOString() })
      .eq('user_id', link.user_id)
    if (error) throw new Error(`save calendar id: ${error.message}`)
    events = []
  }

  // Turned-off courses (Settings) get no events; existing ones are removed.
  const shown = withoutHiddenCourses(assignments ?? [], prefs?.hidden_courses ?? [])
  const plan = planCalendarSync(shown, events, {
    courseColors: prefs?.course_colors ?? {},
    today:        todayIn(link.time_zone),
  })
  for (const event of plan.inserts) await putEvent(token, calendarId!, event, true)
  for (const event of plan.updates) await putEvent(token, calendarId!, event, false)
  for (const id of plan.deletes)    await deleteEvent(token, calendarId!, id)

  return {
    added:   plan.inserts.length,
    updated: plan.updates.length,
    removed: plan.deletes.length,
    total:   plan.inserts.length + plan.updates.length + plan.unchanged,
  }
}

function summary(r: SyncResult) {
  if (!r.added && !r.updated && !r.removed) return `Up to date (${r.total} assignments in Google Calendar).`
  const parts = []
  if (r.added) parts.push(`${r.added} added`)
  if (r.updated) parts.push(`${r.updated} updated`)
  if (r.removed) parts.push(`${r.removed} removed`)
  return `Synced: ${parts.join(', ')}.`
}

async function recordResult(db: SupabaseClient, userId: string, status: 'ok' | 'error', message: string, revoked = false) {
  const patch: Record<string, unknown> = {
    last_synced_at: new Date().toISOString(),
    last_status:    status,
    last_message:   message,
  }
  if (revoked) Object.assign(patch, { refresh_token: null, connected_at: null })
  const { error } = await db.from('google_calendar_links').update(patch).eq('user_id', userId)
  if (error) console.warn(`status write failed: ${error.message}`)
}

async function runOne(db: SupabaseClient, link: Link) {
  try {
    const result = await syncLink(db, link)
    const message = summary(result)
    await recordResult(db, link.user_id, 'ok', message)
    return { ok: true, message, ...result }
  } catch (err) {
    const known   = err instanceof LinkError
    const message = known ? err.message : 'Sync failed on the server. JARVIS will retry.'
    if (!known) console.warn(`sync failed: ${(err as Error).message}`)
    await recordResult(db, link.user_id, 'error', message, err instanceof RevokedError)
    return { ok: false, message }
  }
}

// ── Connect / callback / disconnect ───────────────────────────────────────

async function startConnect(db: SupabaseClient, userId: string, timeZone: unknown) {
  const zone = typeof timeZone === 'string' && Intl.supportedValuesOf('timeZone').includes(timeZone)
    ? timeZone
    : 'America/Toronto'
  const state = randomState()
  const { error } = await db.from('google_calendar_links').upsert({
    user_id:                userId,
    time_zone:              zone,
    oauth_state:            state,
    oauth_state_expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
    updated_at:             new Date().toISOString(),
  }, { onConflict: 'user_id' })
  if (error) return json({ error: 'Could not start connecting. Has migration 008 been run?' }, 500)

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id:     GOOGLE_CLIENT_ID,
    redirect_uri:  REDIRECT_URI,
    response_type: 'code',
    scope:         SCOPE,
    access_type:   'offline',
    // Always ask, so Google always returns a refresh token.
    prompt:        'consent',
    state,
  }).toString()
  return json({ url: url.toString() })
}

async function handleCallback(db: SupabaseClient, params: URLSearchParams) {
  const state = params.get('state') ?? ''
  if (!/^[0-9a-f]{64}$/.test(state)) return text('This link is not valid. Start again from JARVIS → Settings.', 400)

  const { data: link } = await db
    .from('google_calendar_links')
    .select('user_id, refresh_token, calendar_id, time_zone, oauth_state_expires_at')
    .eq('oauth_state', state)
    .maybeSingle()
  if (!link || Date.parse(link.oauth_state_expires_at) < Date.now()) {
    return text('This sign-in link has expired. Start again from JARVIS → Settings.', 400)
  }
  // One use only.
  await db.from('google_calendar_links').update({ oauth_state: null, oauth_state_expires_at: null })
    .eq('user_id', link.user_id)

  if (params.get('error')) {
    return text('Google Calendar was not connected. You can close this tab and try again from JARVIS.')
  }

  let tokens
  try {
    tokens = await tokenRequest({
      grant_type:   'authorization_code',
      code:         params.get('code') ?? '',
      redirect_uri: REDIRECT_URI,
    })
  } catch (err) {
    if (!(err instanceof LinkError)) console.warn(`code exchange failed: ${(err as Error).message}`)
    return text('Google sign-in failed. Close this tab and try again from JARVIS.', 502)
  }
  // Google's consent screen lets the user untick individual permissions.
  if (!String(tokens.scope ?? '').split(' ').includes(SCOPE)) {
    return text('JARVIS needs permission to manage its own calendar. Close this tab and connect again, leaving that box ticked.', 400)
  }
  if (!tokens.refresh_token) return text('Google did not grant offline access. Close this tab and try again.', 502)

  const { error } = await db.from('google_calendar_links').update({
    refresh_token: tokens.refresh_token,
    connected_at:  new Date().toISOString(),
    last_status:   null,
    last_message:  null,
    updated_at:    new Date().toISOString(),
  }).eq('user_id', link.user_id)
  if (error) return text('Could not save the connection. Try again from JARVIS.', 500)

  const result = await runOne(db, { ...link, refresh_token: tokens.refresh_token })
  return text(result.ok
    ? `JARVIS is connected to Google Calendar. ${result.message} You can close this tab and go back to JARVIS.`
    : `JARVIS is connected, but the first sync failed: ${result.message} You can close this tab.`)
}

async function disconnect(db: SupabaseClient, userId: string) {
  const { data: link } = await db
    .from('google_calendar_links')
    .select('user_id, refresh_token, calendar_id, time_zone')
    .eq('user_id', userId)
    .maybeSingle()
  if (link?.refresh_token) {
    // Best effort: the link is deleted even if Google can't be reached.
    try {
      const token = await accessToken(link as Link)
      if (link.calendar_id) await gcal(token, 'DELETE', `/calendars/${encodeURIComponent(link.calendar_id)}`)
      await fetch('https://oauth2.googleapis.com/revoke', {
        method:  'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:    new URLSearchParams({ token: link.refresh_token }),
        signal:  AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
    } catch (err) {
      if (!(err instanceof LinkError)) console.warn(`disconnect cleanup failed: ${(err as Error).message}`)
    }
  }
  const { error } = await db.from('google_calendar_links').delete().eq('user_id', userId)
  if (error) return json({ ok: false, message: 'Could not disconnect. Try again.' }, 500)
  return json({ ok: true, message: 'Disconnected. The JARVIS calendar was removed from Google.' })
}

// ── Entry point ───────────────────────────────────────────────────────────

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  if (req.method === 'GET') return handleCallback(db, new URL(req.url).searchParams)
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return json({ ok: false, message: 'Google Calendar is not set up on the server yet.' }, 503)
  }

  const body = await req.json().catch(() => ({}))
  const select = 'user_id, refresh_token, calendar_id, time_zone'

  // ── Scheduled: every connected user ─────────────────────────────────────
  if (req.headers.get('x-cron-secret') !== null) {
    if (!secretMatches(req.headers.get('x-cron-secret'))) return json({ error: 'unauthorized' }, 401)
    const { data: links, error } = await db
      .from('google_calendar_links')
      .select(select)
      .not('refresh_token', 'is', null)
    if (error) return json({ error: `links: ${error.message}` }, 500)
    let ok = 0
    for (const link of (links ?? []) as Link[]) if ((await runOne(db, link)).ok) ok++
    return json({ links: links?.length ?? 0, ok })
  }

  // ── Signed-in user ──────────────────────────────────────────────────────
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const { data: userData, error: authErr } = await db.auth.getUser(token)
  if (authErr || !userData?.user) return json({ error: 'unauthorized' }, 401)
  const userId = userData.user.id

  if (body.action === 'connect')    return startConnect(db, userId, body.timeZone)
  if (body.action === 'disconnect') return disconnect(db, userId)
  if (body.action !== 'sync')       return json({ error: 'unknown action' }, 400)

  const { data: link, error: linkErr } = await db
    .from('google_calendar_links')
    .select(select)
    .eq('user_id', userId)
    .maybeSingle()
  if (linkErr) return json({ ok: false, message: 'Could not load your Google connection.' }, 500)
  if (!link?.refresh_token) return json({ ok: false, message: 'Google Calendar is not connected.' }, 404)

  return json(await runOne(db, link as Link))
})
