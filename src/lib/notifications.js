import { compareDue, isPastDue } from './dueTime'

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Format a Date as 'YYYY-MM-DD' in the user's local timezone. */
function localDateStr(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// ── Public API ────────────────────────────────────────────────────────────────

export const REMINDER_WINDOW_HOURS = 48

/**
 * Derive overdue and upcoming reminders from an assignments array.
 *
 * Rules:
 * - Completed assignments are never included.
 * - An assignment is overdue once its deadline has passed: its due time if
 *   it has one, otherwise the end of its due date (see lib/dueTime).
 * - An assignment is upcoming when it is due today or within the next
 *   REMINDER_WINDOW_HOURS hours, measured from right now.
 * - String comparison on 'YYYY-MM-DD' is safe for ISO dates and keeps
 *   the logic in local time, matching the app-wide `dueDate + 'T00:00:00'`
 *   convention.
 *
 * Returns { upcoming, overdue, total } — arrays sorted by dueDate ascending
 * for upcoming and descending (most recent first) for overdue.
 */
export function deriveReminders(assignments) {
  const now      = new Date()
  const windowEnd    = new Date(now.getTime() + REMINDER_WINDOW_HOURS * 60 * 60 * 1000)
  const windowEndStr = localDateStr(windowEnd)

  const upcoming = []
  const overdue  = []

  for (const a of assignments) {
    if (a.status === 'completed') continue
    if (isPastDue(a, now)) {
      overdue.push(a)
    } else if (a.dueDate <= windowEndStr) {
      upcoming.push(a)
    }
  }

  upcoming.sort(compareDue)
  overdue.sort((a, b) => compareDue(b, a)) // most recent first

  return { upcoming, overdue, total: upcoming.length + overdue.length }
}
