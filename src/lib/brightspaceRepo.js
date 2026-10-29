import { supabase } from './supabaseClient'

// Phase 6 — Brightspace calendar feed. The feed link itself is write-only from
// the browser (see migration 006): it can be saved or removed, never read back.

/** Accepts the link as Brightspace shows it (webcal:// or https://). */
export function normalizeFeedUrl(input) {
  const url = input.trim().replace(/^webcal:\/\//i, 'https://')
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || !u.pathname.includes('/d2l/le/calendar/feed/')) return null
    return url
  } catch {
    return null
  }
}

/** Connection status for the signed-in user, or null when no link is saved. */
export async function fetchBrightspaceStatus() {
  const { data, error } = await supabase
    .from('brightspace_feeds')
    .select('last_synced_at, last_status, last_message')
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    lastSyncedAt: data.last_synced_at,
    lastStatus:   data.last_status,
    lastMessage:  data.last_message,
  }
}

export async function saveBrightspaceFeed(url) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto'
  const { error } = await supabase.rpc('set_brightspace_feed', { p_url: url, p_time_zone: timeZone })
  if (error) throw error
}

/** Removes the link. Already-imported assignments are kept. */
export async function removeBrightspaceFeed() {
  const { error } = await supabase.from('brightspace_feeds').delete().not('user_id', 'is', null)
  if (error) throw error
}

/** Runs a sync now. Resolves to { ok, message } (also for "nothing to do" replies). */
export async function syncBrightspaceNow() {
  const { data, error } = await supabase.functions.invoke('sync-brightspace', { body: {} })
  if (!error) return data
  // Non-2xx replies still carry { ok:false, message } from the function.
  try {
    const body = await error.context?.json()
    if (body?.message) return { ok: false, message: body.message }
  } catch {
    // not JSON
  }
  return { ok: false, message: 'Could not reach the sync service. Try again later.' }
}
