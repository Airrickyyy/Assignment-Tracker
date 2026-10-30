import { supabase } from './supabaseClient'
import { openExternal } from './desktop'
import { isDesktopApp } from './platform'

// Phase 6 — Google Calendar export (JARVIS → Google). The Google tokens live
// on the server only (see migration 008); the browser reads the status and
// asks the google-calendar Edge Function to connect, sync or disconnect.

/** How long after the last assignment change the export runs. */
export const SYNC_DELAY_MS = 4000

/** Connection status for the signed-in user, or null when never connected. */
export async function fetchGoogleCalendarStatus() {
  const { data, error } = await supabase
    .from('google_calendar_links')
    .select('connected_at, last_synced_at, last_status, last_message')
    .maybeSingle()
  if (error) throw error
  knownConnected = !!data?.connected_at
  if (!data) return null
  return {
    connected:    !!data.connected_at,
    lastSyncedAt: data.last_synced_at,
    lastStatus:   data.last_status,
    lastMessage:  data.last_message,
  }
}

async function call(action, extra = {}) {
  const { data, error } = await supabase.functions.invoke('google-calendar', { body: { action, ...extra } })
  if (!error) return data
  // Non-2xx replies still carry { ok:false, message } from the function.
  try {
    const body = await error.context?.json()
    if (body?.message || body?.error) return { ok: false, message: body.message ?? body.error }
  } catch {
    // not JSON
  }
  return { ok: false, message: 'Could not reach the Google Calendar service. Try again later.' }
}

/**
 * Opens Google's consent page (system browser in the desktop app, a new tab
 * in the browser). Resolves to { ok, message? }. Google sends the user back to
 * the Edge Function, so the caller polls fetchGoogleCalendarStatus() after.
 */
export async function startGoogleConnect() {
  // Open the tab before the await so popup blockers see a user click.
  const tab = isDesktopApp ? null : window.open('', '_blank')
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto'
  const result = await call('connect', { timeZone })
  if (!result?.url) {
    tab?.close()
    return { ok: false, message: result?.message ?? 'Could not start connecting to Google.' }
  }
  if (isDesktopApp) await openExternal(result.url)
  else if (tab) tab.location.href = result.url
  else window.location.assign(result.url)
  return { ok: true }
}

/** Runs the export now. Resolves to { ok, message }. */
export async function syncGoogleCalendarNow() {
  const result = await call('sync')
  if (result?.ok) knownConnected = true
  return result
}

/** Removes the JARVIS calendar from Google and revokes access. */
export async function disconnectGoogleCalendar() {
  const result = await call('disconnect')
  if (result?.ok) knownConnected = false
  return result
}

// ── Automatic export after assignment changes ─────────────────────────────
// null = not checked yet this session. Assignment writes call
// requestGoogleCalendarSync(); several quick edits become one export.

let knownConnected = null
let timer = null

async function runScheduledSync() {
  timer = null
  if (knownConnected === null) {
    try {
      await fetchGoogleCalendarStatus()
    } catch {
      return // migration 008 not run, or offline: the hourly job catches up
    }
  }
  if (knownConnected) await call('sync')
}

export function requestGoogleCalendarSync() {
  if (knownConnected === false) return
  clearTimeout(timer)
  timer = setTimeout(runScheduledSync, SYNC_DELAY_MS)
}

/** Test hook: forget cached state between tests. */
export function resetGoogleCalendarSyncState() {
  clearTimeout(timer)
  timer = null
  knownConnected = null
}
