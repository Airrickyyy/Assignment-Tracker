import { isPastDue } from './dueTime'

// The stored `status` column is only recomputed on create/edit, so an
// assignment saved as 'pending' stays 'pending' after its due date passes.
// Views use the effective status instead: completed stays completed,
// anything else is overdue once its deadline has passed: its due time if it
// has one, otherwise the end of its due date (local time).

export function effectiveStatus(assignment, now = new Date()) {
  if (assignment.status === 'completed') return 'completed'
  return isPastDue(assignment, now) ? 'overdue' : 'pending'
}

/** Assignments with `status` replaced by the effective status. Unchanged items keep their identity. */
export function withEffectiveStatus(assignments, now = new Date()) {
  return assignments.map(a => {
    const status = effectiveStatus(a, now)
    return status === a.status ? a : { ...a, status }
  })
}

/** Whole calendar days from `today` to `dueDate` (negative when past). */
export function daysUntil(dueDate, today) {
  return Math.round(
    (new Date(dueDate + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86_400_000,
  )
}
