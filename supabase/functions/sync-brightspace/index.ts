// sync-brightspace — Phase 6 Brightspace calendar feed import.
//
// Two callers:
// - pg_cron every 3 hours (x-cron-secret header) → syncs every saved feed.
// - "Sync now" in Settings (the user's JWT) → syncs only that user's feed.
//
// The feed URL contains a private token: it is never logged or returned.
// Deploy with --no-verify-jwt: this function checks the JWT or secret itself.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  isBrightspaceFeedUrl,
  parseIcs,
  planSync,
  selectDueItems,
} from '../_shared/brightspaceFeed.js'
import { withoutHiddenCourses } from '../_shared/hiddenCourses.js'

const SUPABASE_URL     = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET      = Deno.env.get('CRON_SECRET') ?? ''

const FETCH_TIMEOUT_MS = 20_000
const MAX_FEED_BYTES   = 10 * 1024 * 1024
// "Sync now" pressed repeatedly shouldn't hammer Brightspace.
const MANUAL_COOLDOWN_MS = 15_000

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Feed = {
  user_id: string
  feed_url: string
  time_zone: string
  last_synced_at: string | null
}

type SyncResult = { added: number; updated: number; unchanged: number; total: number }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

function secretMatches(given: string | null): boolean {
  if (!CRON_SECRET || !given || given.length !== CRON_SECRET.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ CRON_SECRET.charCodeAt(i)
  return diff === 0
}

class FeedError extends Error {}

async function fetchFeed(url: string): Promise<string> {
  if (!isBrightspaceFeedUrl(url)) throw new FeedError('The saved link is not a Brightspace calendar feed.')
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' })
  } catch {
    throw new FeedError('Could not reach Brightspace. It may be down; JARVIS will retry.')
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new FeedError('Brightspace rejected the link. It may have been reset — paste a new one.')
  }
  if (!res.ok) throw new FeedError(`Brightspace returned an error (${res.status}). JARVIS will retry.`)
  const text = await res.text()
  if (text.length > MAX_FEED_BYTES) throw new FeedError('The feed is unexpectedly large.')
  if (!text.includes('BEGIN:VCALENDAR')) throw new FeedError('The link did not return a calendar.')
  return text
}

async function syncFeed(db: SupabaseClient, feed: Feed): Promise<SyncResult> {
  const text  = await fetchFeed(feed.feed_url)
  const { data: prefs } = await db
    .from('user_preferences')
    .select('default_priority, hidden_courses')
    .eq('user_id', feed.user_id)
    .maybeSingle()
  // Courses turned off in Settings: nothing new imported, nothing updated.
  // Once turned back on, the next sync catches up.
  const items = withoutHiddenCourses(selectDueItems(parseIcs(text, { timeZone: feed.time_zone }), {
    now: new Date(),
    timeZone: feed.time_zone,
  }), prefs?.hidden_courses ?? [])

  const { data: linkRows, error: linkErr } = await db
    .from('brightspace_items')
    .select('uid, assignment_id, synced_title, synced_due_date, synced_due_time')
    .eq('user_id', feed.user_id)
  if (linkErr) throw new Error(`links: ${linkErr.message}`)
  const links = new Map((linkRows ?? []).map(r => [r.uid, r]))

  const { inserts, updates, unchanged } = planSync(items, links)

  // ── New items ───────────────────────────────────────────────────────────
  if (inserts.length) {
    const priority = prefs?.default_priority ?? 'medium'

    const rows = inserts.map(item => ({
      id:           crypto.randomUUID(),
      user_id:      feed.user_id,
      title:        item.title,
      course:       item.course,
      due_date:     item.dueDate,
      due_time:     item.dueTime,
      priority,
      status:       item.past ? 'completed' : 'pending',
      // Past deadlines count as completed on their due day, not today.
      completed_at: item.past ? (item.dueAt ?? `${item.dueDate}T12:00:00Z`) : null,
      description:  item.description,
    }))
    const { error: insErr } = await db.from('assignments').insert(rows)
    if (insErr) throw new Error(`insert assignments: ${insErr.message}`)

    const { error: linkInsErr } = await db.from('brightspace_items').insert(
      inserts.map((item, i) => ({
        user_id:         feed.user_id,
        uid:             item.uid,
        assignment_id:   rows[i].id,
        synced_title:    item.title,
        synced_due_date: item.dueDate,
        synced_due_time: item.dueTime,
      })),
    )
    if (linkInsErr) {
      // Without links the next sync would insert them again — undo.
      await db.from('assignments').delete().in('id', rows.map(r => r.id))
      throw new Error(`insert links: ${linkInsErr.message}`)
    }
  }

  // ── Changed items ───────────────────────────────────────────────────────
  for (const { item, assignmentId, patch } of updates) {
    const { error: updErr } = await db
      .from('assignments')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', assignmentId)
      .eq('user_id', feed.user_id)
    if (updErr) throw new Error(`update assignment: ${updErr.message}`)
    const { error: linkUpdErr } = await db
      .from('brightspace_items')
      .update({ synced_title: item.title, synced_due_date: item.dueDate, synced_due_time: item.dueTime, updated_at: new Date().toISOString() })
      .eq('user_id', feed.user_id)
      .eq('uid', item.uid)
    if (linkUpdErr) throw new Error(`update link: ${linkUpdErr.message}`)
  }

  return { added: inserts.length, updated: updates.length, unchanged, total: items.length }
}

async function recordResult(db: SupabaseClient, userId: string, status: 'ok' | 'error', message: string) {
  const { error } = await db
    .from('brightspace_feeds')
    .update({ last_synced_at: new Date().toISOString(), last_status: status, last_message: message })
    .eq('user_id', userId)
  if (error) console.warn(`status write failed: ${error.message}`)
}

function summary(r: SyncResult) {
  if (!r.added && !r.updated) return `Up to date (${r.total} Brightspace due dates).`
  const parts = []
  if (r.added) parts.push(`${r.added} new`)
  if (r.updated) parts.push(`${r.updated} updated`)
  return `Synced: ${parts.join(', ')}.`
}

async function runOne(db: SupabaseClient, feed: Feed) {
  try {
    const result = await syncFeed(db, feed)
    const message = summary(result)
    await recordResult(db, feed.user_id, 'ok', message)
    return { ok: true, message, ...result }
  } catch (err) {
    const message = err instanceof FeedError ? err.message : 'Sync failed on the server. Try again later.'
    if (!(err instanceof FeedError)) console.warn(`sync failed: ${(err as Error).message}`)
    await recordResult(db, feed.user_id, 'error', message)
    return { ok: false, message }
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const select = 'user_id, feed_url, time_zone, last_synced_at'

  // ── Scheduled: every feed ───────────────────────────────────────────────
  if (req.headers.get('x-cron-secret') !== null) {
    if (!secretMatches(req.headers.get('x-cron-secret'))) return json({ error: 'unauthorized' }, 401)
    const { data: feeds, error } = await db.from('brightspace_feeds').select(select)
    if (error) return json({ error: `feeds: ${error.message}` }, 500)
    let ok = 0
    for (const feed of (feeds ?? []) as Feed[]) if ((await runOne(db, feed)).ok) ok++
    return json({ feeds: feeds?.length ?? 0, ok })
  }

  // ── "Sync now": the signed-in user's feed ───────────────────────────────
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const { data: userData, error: authErr } = await db.auth.getUser(token)
  if (authErr || !userData?.user) return json({ error: 'unauthorized' }, 401)

  const { data: feed, error: feedErr } = await db
    .from('brightspace_feeds')
    .select(select)
    .eq('user_id', userData.user.id)
    .maybeSingle()
  if (feedErr) return json({ error: 'Could not load your Brightspace link.' }, 500)
  if (!feed) return json({ ok: false, message: 'No Brightspace link saved yet.' }, 404)

  const last = feed.last_synced_at ? Date.parse(feed.last_synced_at) : 0
  if (Date.now() - last < MANUAL_COOLDOWN_MS) {
    return json({ ok: false, message: 'Synced a moment ago — try again in a few seconds.' }, 429)
  }

  return json(await runOne(db, feed as Feed))
})
