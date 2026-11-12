// Brightspace calendar feed (.ics) → JARVIS assignments. Phase 6.
//
// Shared between the sync-brightspace Edge Function (Deno) and Vitest (Node).
// Plain JS, no imports, so both runtimes can load it unchanged.
//
// What a Brightspace feed contains (Carleton, checked 2026-10-14): every
// calendar event the user can see since their first term — "<item> - Due",
// "<item> - Available", "<item> - Availability Ends", plain course events, and
// "Quiz/Submission Folder Special Access: <item> - Due" entries. Plain "- Due"
// events are the user's deadlines. A Special Access due date is too, when it's
// the only one for that quiz/folder (ELEC 2501 lab reports, the EHS lab safety
// quiz); when a quiz/folder has many, they're per-section dates for every lab
// section (CHEM 1101) and the feed doesn't say which one is the user's.

const DUE_SUFFIX = ' - Due'
const SPECIAL_ACCESS = /^.*special access:\s*/i

// Dropbox companions of an assignment ("Assignment 3: Place to upload your
// solution") share its course and due day; the descriptive title wins.
const UPLOAD_COMPANION = /upload|place to|place your|submission folder/i

// ── iCalendar parsing ────────────────────────────────────────────────────────

function unescapeText(value) {
  return value.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
}

/** Offset (ms) of `timeZone` from UTC at the instant `date`. */
function zoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date)
  const get = type => Number(parts.find(p => p.type === type).value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - date.getTime()
}

/** Wall-clock time in `timeZone` → Date. */
function zonedToDate(y, mo, d, h, mi, s, timeZone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  const first = guess - zoneOffsetMs(new Date(guess), timeZone)
  // Second pass settles instants near a daylight-saving change.
  return new Date(guess - zoneOffsetMs(new Date(first), timeZone))
}

/**
 * Parse a DTSTART property (params + value).
 * Returns { date: 'YYYY-MM-DD' } for all-day values or { at: Date } for times.
 */
function parseDateValue(params, value, defaultZone) {
  const allDay = /^(\d{4})(\d{2})(\d{2})$/.exec(value)
  if (allDay) return { date: `${allDay[1]}-${allDay[2]}-${allDay[3]}` }

  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number)
  if (m[7] === 'Z') return { at: new Date(Date.UTC(y, mo - 1, d, h, mi, s)) }
  const tzid = /(?:^|;)TZID=([^;]+)/.exec(params)?.[1]?.replace(/^"|"$/g, '')
  try {
    return { at: zonedToDate(y, mo, d, h, mi, s, tzid || defaultZone) }
  } catch {
    return { at: zonedToDate(y, mo, d, h, mi, s, defaultZone) }
  }
}

/**
 * Parse VEVENTs from iCalendar text.
 * Returns [{ uid, summary, location, description, start }] where start is
 * { at: Date } or { date: 'YYYY-MM-DD' } (null if missing/unparseable).
 */
export function parseIcs(text, { timeZone = 'UTC' } = {}) {
  // Unfold continuation lines (RFC 5545 §3.1).
  const lines = text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const events = []
  let cur = null

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue }
    if (line === 'END:VEVENT') {
      if (cur) events.push(cur)
      cur = null
      continue
    }
    if (!cur) continue
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const head  = line.slice(0, colon)
    const value = line.slice(colon + 1)
    const semi  = head.indexOf(';')
    const name   = (semi < 0 ? head : head.slice(0, semi)).toUpperCase()
    const params = semi < 0 ? '' : head.slice(semi + 1)
    switch (name) {
      case 'UID':         cur.uid = value.trim(); break
      case 'SUMMARY':     cur.summary = unescapeText(value).trim(); break
      case 'LOCATION':    cur.location = unescapeText(value).trim(); break
      case 'DESCRIPTION': cur.description = unescapeText(value); break
      case 'DTSTART':     cur.start = parseDateValue(params, value.trim(), timeZone); break
    }
  }

  return events.map(e => ({
    uid:         e.uid ?? '',
    summary:     e.summary ?? '',
    location:    e.location ?? '',
    description: e.description ?? '',
    start:       e.start ?? null,
  }))
}

// ── Mapping ──────────────────────────────────────────────────────────────────

/** 'YYYY-MM-DD' for `date` in `timeZone`. */
function localDate(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)
}

/** 'HH:MM' (24 h) for `date` in `timeZone`. */
function localClock(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const get = type => parts.find(p => p.type === type).value
  return `${get('hour')}:${get('minute')}`
}

function localTime(date, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, hour: 'numeric', minute: '2-digit',
  }).format(date)
}

/** "Merged SYSC2310 A:B Intro to Digital Systems (LEC) Fall 2026 [..]" → "SYSC 2310". */
export function courseCode(location) {
  const m = /\b([A-Z]{4})\s?(\d{4})/.exec(location)
  return m ? `${m[1]} ${m[2]}` : ''
}

/** First day of the current term (Jan 1 / May 1 / Sep 1) as 'YYYY-MM-DD'. */
export function termStart(now, timeZone) {
  const today = localDate(now, timeZone)
  const year  = today.slice(0, 4)
  const month = Number(today.slice(5, 7))
  if (month >= 9) return `${year}-09-01`
  if (month >= 5) return `${year}-05-01`
  return `${year}-01-01`
}

function eventLink(description) {
  return /View event - (https:\/\/\S+)/.exec(description)?.[1] ?? null
}

/** The quiz/folder an event belongs to ("qi193991"), or its course + title. */
function itemKey(e, title) {
  const m = /[?&](qi|db)=(\d+)/.exec(e.description)
  return m ? `${m[1]}${m[2]}` : `${courseCode(e.location)}|${title}`
}

function eventInstant(e) {
  return e.start.at ? e.start.at.toISOString() : e.start.date
}

/**
 * Pick this term's real deadlines from parsed feed events.
 *
 * Returns [{ uid, title, course, dueDate, dueAt, past, description }]:
 * - dueDate: 'YYYY-MM-DD' in `timeZone`; dueTime: 'HH:MM' there, or null
 *   for all-day events.
 * - dueAt:   ISO instant, or null for all-day events.
 * - past:    the deadline has already passed (imported as completed).
 */
export function selectDueItems(events, { now, timeZone }) {
  const fromDate = termStart(now, timeZone)
  const candidates = []

  const dues = []
  for (const e of events) {
    if (!e.uid || !e.start || !e.summary.endsWith(DUE_SUFFIX)) continue
    const special = SPECIAL_ACCESS.test(e.summary)
    const title = e.summary.replace(SPECIAL_ACCESS, '').slice(0, -DUE_SUFFIX.length).trim()
    if (title) dues.push({ e, title, special, key: itemKey(e, title) })
  }

  // Per quiz/folder: does it have a plain due date, and how many distinct
  // Special Access due dates?
  const plainKeys = new Set(dues.filter(d => !d.special).map(d => d.key))
  const specialDates = new Map()
  for (const d of dues.filter(d => d.special)) {
    const dates = specialDates.get(d.key) ?? new Set()
    dates.add(eventInstant(d.e))
    specialDates.set(d.key, dates)
  }

  for (const { e, title, special, key } of dues) {
    if (special && (plainKeys.has(key) || specialDates.get(key).size > 1)) continue

    const at      = e.start.at ?? null
    const dueDate = at ? localDate(at, timeZone) : e.start.date
    if (dueDate < fromDate) continue

    const past = at ? at.getTime() <= now.getTime() : dueDate < localDate(now, timeZone)
    const lines = [`Imported from Brightspace${at ? ` · due ${localTime(at, timeZone)}` : ''}`]
    const link = eventLink(e.description)
    if (link) lines.push(link)

    candidates.push({
      uid: e.uid,
      title: title.slice(0, 300),
      // Non-course org units ("EHS: Laboratory Safety Training") keep their name.
      course: courseCode(e.location) || e.location.slice(0, 60),
      dueDate,
      dueTime: at ? localClock(at, timeZone) : null,
      dueAt: at ? at.toISOString() : null,
      past,
      description: lines.join('\n'),
    })
  }

  // Merge upload companions into the assignment they belong to. Grouped by
  // day, not instant: the two can differ by seconds (23:59:00 vs 23:59:59).
  const groups = new Map()
  for (const c of candidates) {
    const key = `${c.course}|${c.dueDate}`
    const list = groups.get(key) ?? []
    list.push(c)
    groups.set(key, list)
  }
  const items = []
  for (const list of groups.values()) {
    const named = list.filter(c => !UPLOAD_COMPANION.test(c.title))
    items.push(...(list.length > 1 && named.length ? named : list))
  }

  items.sort((a, b) => (a.dueAt ?? a.dueDate).localeCompare(b.dueAt ?? b.dueDate) || a.title.localeCompare(b.title))
  return items
}

// ── Sync planning ────────────────────────────────────────────────────────────

/**
 * Decide what a sync writes.
 *
 * `links` maps feed uid → { assignment_id, synced_title, synced_due_date, synced_due_time }
 * for every item imported before. assignment_id is null when the user deleted
 * the assignment — it stays deleted.
 *
 * A linked assignment is only changed where Brightspace changed since the last
 * sync, so the user's own edits (title, priority, completed) are kept.
 *
 * Returns { inserts: [item], updates: [{ item, assignmentId, patch }], unchanged }.
 */
export function planSync(items, links) {
  const inserts = []
  const updates = []
  let unchanged = 0

  for (const item of items) {
    const link = links.get(item.uid)
    if (!link) { inserts.push(item); continue }
    if (!link.assignment_id) { unchanged++; continue }

    const patch = {}
    if (item.dueDate !== link.synced_due_date) patch.due_date = item.dueDate
    // Imports from before due times (migration 010) have no synced time: the
    // first sync after it fills in the real deadline time.
    if (item.dueTime !== (link.synced_due_time?.slice(0, 5) ?? null)) patch.due_time = item.dueTime
    if (item.title !== link.synced_title) patch.title = item.title
    if (Object.keys(patch).length) updates.push({ item, assignmentId: link.assignment_id, patch })
    else unchanged++
  }

  return { inserts, updates, unchanged }
}

/** Light check before storing or fetching a feed URL. */
export function isBrightspaceFeedUrl(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.pathname.includes('/d2l/le/calendar/feed/') && url.length <= 2048
  } catch {
    return false
  }
}
