// Weekly learning list (migration 014). Pure helpers: weeks run Monday to
// Sunday and each week's list is due Sunday 11:59 PM local time (user
// decision 2026-11-12). Unfinished items from a past week are "overdue";
// that is the condition that will later turn on Instagram/YouTube blocking.

import { isoDate } from './classSchedule'

export const LEARNING_KINDS = [
  { value: 'learn',    label: 'To learn' },
  { value: 'confused', label: "Didn't get it in class" },
]

export function learningKindLabel(kind) {
  return LEARNING_KINDS.find(k => k.value === kind)?.label ?? 'To learn'
}

/** Monday ('YYYY-MM-DD') of the week containing `date`. */
export function weekStartOf(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return isoDate(d)
}

/** 'YYYY-MM-DD' shifted by `weeks` weeks. */
export function shiftWeeks(weekStart, weeks) {
  const d = new Date(`${weekStart}T00:00:00`)
  d.setDate(d.getDate() + weeks * 7)
  return isoDate(d)
}

/** The moment a week's list is due: its Sunday at 11:59:59.999 PM local. */
export function weekDeadline(weekStart) {
  const d = new Date(`${weekStart}T23:59:59.999`)
  d.setDate(d.getDate() + 6)
  return d
}

/** "Nov 9 – Nov 15" for the week starting `weekStart`. */
export function formatWeek(weekStart) {
  const fmt = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const start = new Date(`${weekStart}T00:00:00`)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  return `${fmt(start)} – ${fmt(end)}`
}

/** "3 days left" / "1 day left" / "Due tonight" until this week's deadline. */
export function timeLeft(now = new Date()) {
  const deadline = weekDeadline(weekStartOf(now))
  const days = Math.floor((deadline - now) / 86_400_000)
  if (days <= 0) return 'Due tonight'
  return `${days} day${days === 1 ? '' : 's'} left`
}

function byCreated(a, b) {
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
}

/**
 * Split items for display:
 *   thisWeek  — this week's items (unfinished first, then done)
 *   overdue   — unfinished items from weeks whose deadline has passed
 *   wouldBlock — true when anything is overdue (future blocking trigger)
 */
export function learningStatus(items, now = new Date()) {
  const current = weekStartOf(now)
  const thisWeek = items
    .filter(i => i.weekStart === current)
    .sort((a, b) => Number(a.done) - Number(b.done) || byCreated(a, b))
  const overdue = items
    .filter(i => !i.done && i.weekStart < current)
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart) || byCreated(a, b))
  return {
    weekStart: current,
    thisWeek,
    overdue,
    doneCount: thisWeek.filter(i => i.done).length,
    wouldBlock: overdue.length > 0,
  }
}

/** New-item form → field errors (empty when valid). */
export function validateLearningItem(form) {
  const errors = {}
  const text = form.text.trim()
  if (!text) errors.text = 'Write what you need to learn.'
  else if (text.length > 300) errors.text = 'Keep it under 300 characters.'
  return errors
}
