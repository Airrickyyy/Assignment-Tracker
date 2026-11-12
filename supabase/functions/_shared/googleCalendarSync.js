// Phase 6 — Google Calendar export (JARVIS → Google, one way).
//
// Pure planning logic shared by the google-calendar Edge Function (Deno) and
// Vitest. JARVIS owns one secondary "JARVIS" calendar in the user's Google
// account; every assignment is an all-day event on its due date. Event ids are
// derived from assignment ids, so a sync can always tell which event belongs
// to which assignment without a mapping table.

/** Assignments due before this many days ago are not exported. */
export const KEEP_PAST_DAYS = 120

const EVENT_ID_PREFIX = 'jv'

const EVENT_FOOTER = 'Added by JARVIS. Edit it in JARVIS: changes made here are overwritten.'

// Shown at the start of the title of open assignments (course colors stay the
// event color, so priority needs its own cue). Low priority has no marker.
export const PRIORITY_MARKERS = { high: '🔴 ', medium: '🟡 ' }

// Google Calendar event color ids for each COURSE_PALETTE slot in
// src/lib/courseColors.js (same order). Picked by eye from Google's 11 event
// colors; nearest-RGB would give Orange and Red the same Tangerine.
export const GOOGLE_COLOR_BY_SLOT = [
  '7',  // Blue    → Peacock
  '6',  // Orange  → Tangerine
  '2',  // Aqua    → Sage
  '5',  // Yellow  → Banana
  '4',  // Magenta → Flamingo
  '10', // Green   → Basil
  '9',  // Violet  → Blueberry
  '11', // Red     → Tomato
]

/**
 * Google event ids may only use 0-9 and a-v (base32hex). A UUID without its
 * dashes is lowercase hex, which fits.
 */
export function eventIdFor(assignmentId) {
  return EVENT_ID_PREFIX + String(assignmentId).replace(/-/g, '').toLowerCase()
}

/** True for events JARVIS created (anything else in the calendar is left alone). */
export function isJarvisEventId(eventId) {
  return typeof eventId === 'string' && /^jv[0-9a-f]{32}$/.test(eventId)
}

/** Same normalization as courseKey() in src/lib/courseColors.js. */
function courseKey(course) {
  return (course ?? '').toUpperCase().replace(/\s+/g, '')
}

/** 'YYYY-MM-DD' plus n days. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 'HH:MM[:SS]' → '5:00 PM'. */
function formatClock(time) {
  const [h, m] = String(time).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

/** The event JARVIS wants in Google for one assignment (DB row shape). */
export function buildEvent(assignment, courseColors) {
  const course = (assignment.course ?? '').trim()
  const done   = assignment.status === 'completed'
  const name   = course ? `${course} · ${assignment.title}` : assignment.title
  // Events stay all-day (a deadline isn't a block of time); the due time
  // leads the description.
  const notes  = [
    assignment.due_time ? `Due ${formatClock(assignment.due_time)}` : '',
    (assignment.description ?? '').trim(),
  ].filter(Boolean).join('\n')

  const event = {
    id:           eventIdFor(assignment.id),
    summary:      done ? `✓ ${name}` : `${PRIORITY_MARKERS[assignment.priority] ?? ''}${name}`,
    description:  notes ? `${notes}\n\n${EVENT_FOOTER}` : EVENT_FOOTER,
    start:        { date: assignment.due_date },
    end:          { date: addDays(assignment.due_date, 1) },
    // A deadline isn't a meeting: don't show the day as busy, and leave
    // reminders to JARVIS so the user isn't notified twice.
    transparency: 'transparent',
    reminders:    { useDefault: false, overrides: [] },
  }
  const slot = courseColors?.[courseKey(course)]
  if (Number.isInteger(slot) && GOOGLE_COLOR_BY_SLOT[slot]) event.colorId = GOOGLE_COLOR_BY_SLOT[slot]
  return event
}

function sameEvent(want, have) {
  return want.summary === (have.summary ?? '')
    && want.description === (have.description ?? '')
    && want.start.date === have.start?.date
    && want.end.date === have.end?.date
    && (want.colorId ?? null) === (have.colorId ?? null)
    && want.transparency === (have.transparency ?? 'opaque')
}

/**
 * Compare assignments with the events currently in the JARVIS calendar.
 * `today` is 'YYYY-MM-DD'. Returns the Google calls to make:
 * { inserts: [event], updates: [event], deletes: [eventId], unchanged }.
 */
export function planCalendarSync(assignments, events, { courseColors, today }) {
  const cutoff = addDays(today, -KEEP_PAST_DAYS)
  const want = new Map()
  for (const a of assignments) {
    if (!a.due_date || a.due_date < cutoff) continue
    const event = buildEvent(a, courseColors)
    want.set(event.id, event)
  }

  const have = new Map()
  for (const e of events) if (isJarvisEventId(e.id)) have.set(e.id, e)

  const inserts = []
  const updates = []
  let unchanged = 0
  for (const [id, event] of want) {
    const existing = have.get(id)
    if (!existing) inserts.push(event)
    else if (sameEvent(event, existing)) unchanged++
    else updates.push(event)
  }
  const deletes = [...have.keys()].filter(id => !want.has(id))

  return { inserts, updates, deletes, unchanged }
}
