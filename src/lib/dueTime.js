// Optional due time (migration 010). An assignment has `dueDate`
// ('YYYY-MM-DD') and may have `dueTime` ('HH:MM', 24 h, local time).
// Without a time it is due by the end of its day, as before times existed.

import { formatTime } from './classSchedule'

// Same as localDateStr in ./quickPanel (not imported: quickPanel uses this module).
function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** True once the assignment's deadline has passed at `now`. */
export function isPastDue(assignment, now = new Date()) {
  if (!assignment.dueTime) return assignment.dueDate < localDate(now)
  return now >= new Date(`${assignment.dueDate}T${assignment.dueTime}`)
}

/** Sort by due date, then due time; untimed items last within their day. */
export function compareDue(a, b) {
  return a.dueDate.localeCompare(b.dueDate)
    || (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99')
}

/** ' · 5:00 PM' for a timed assignment, '' otherwise (append to a date label). */
export function dueTimeSuffix(assignment) {
  return assignment.dueTime ? ` · ${formatTime(assignment.dueTime)}` : ''
}

/** 'HH:MM:SS' / 'HH:MM' / null from the database → 'HH:MM' or undefined. */
export function normalizeDueTime(value) {
  return value ? String(value).slice(0, 5) : undefined
}
