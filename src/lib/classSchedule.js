// Weekly class schedule (migration 009). Pure helpers shared by the Schedule
// view, the Dashboard's Today's Schedule and the Quick Panel now/next line.
// Times are 'HH:MM' (24 h) local time; weekdays are ISO, 1 = Monday.

export const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday'    },
  { value: 2, short: 'Tue', long: 'Tuesday'   },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday'  },
  { value: 5, short: 'Fri', long: 'Friday'    },
  { value: 6, short: 'Sat', long: 'Saturday'  },
  { value: 7, short: 'Sun', long: 'Sunday'    },
]

export const CLASS_KINDS = [
  { value: 'lecture',  label: 'Lecture'  },
  { value: 'lab',      label: 'Lab'      },
  { value: 'tutorial', label: 'Tutorial' },
  { value: 'seminar',  label: 'Seminar'  },
  { value: 'other',    label: 'Other'    },
]

export function kindLabel(kind) {
  return CLASS_KINDS.find(k => k.value === kind)?.label ?? 'Class'
}

/** ISO weekday (1 = Mon … 7 = Sun) of a Date. */
export function isoWeekday(date) {
  return date.getDay() === 0 ? 7 : date.getDay()
}

export function toMinutes(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number)
  return h * 60 + m
}

/** '14:05' → '2:05 PM'. */
export function formatTime(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`
}

function byStart(a, b) {
  return a.startTime.localeCompare(b.startTime) || a.course.localeCompare(b.course)
}

const DAY_MS = 86_400_000

/** Monday (local) of the week containing `date`, as a UTC day number. */
function weekNumber(date) {
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
  return Math.floor((day - 4) / 7) // 1970-01-05 was a Monday
}

/**
 * Whether `meeting` happens in the week of `date`: always for weekly classes;
 * for every-other-week ones (weekAnchor = a date it meets on), only in weeks
 * an even number of weeks from the anchor's week.
 */
export function meetsInWeekOf(meeting, date) {
  if (!meeting.weekAnchor) return true
  const anchor = new Date(`${meeting.weekAnchor}T00:00:00`)
  return Math.abs(weekNumber(date) - weekNumber(anchor)) % 2 === 0
}

/** Local calendar date → 'YYYY-MM-DD'. */
export function isoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Whether `dateKey` ('YYYY-MM-DD') is inside the meeting's term (migration 013; blank = open-ended). */
export function inTerm(meeting, dateKey) {
  return (!meeting.startsOn || dateKey >= meeting.startsOn) && (!meeting.endsOn || dateKey <= meeting.endsOn)
}

/** 'upcoming' before the first class, 'ended' after the last one, otherwise null. */
export function termState(meeting, date = new Date()) {
  const key = isoDate(date)
  if (meeting.startsOn && key < meeting.startsOn) return 'upcoming'
  if (meeting.endsOn && key > meeting.endsOn) return 'ended'
  return null
}

/** The no-class break covering `date` ({ label, start, end }), or null. */
export function breakOn(breaks = [], date) {
  const key = isoDate(date)
  return breaks.find(b => key >= b.start && key <= b.end) ?? null
}

/** Breaks sorted by start date. */
export function sortBreaks(breaks = []) {
  return [...breaks].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
}

/** Break form values → field errors (empty when valid). `end` blank = one day. */
export function validateBreak(form) {
  const errors = {}
  if (!form.start) errors.start = 'Pick the first day off.'
  else if (form.end && form.end < form.start) errors.end = 'Must be on or after the first day.'
  if (form.label.length > 60) errors.label = 'Keep it under 60 characters.'
  return errors
}

/** "Oct 26" / "Oct 26 – Oct 30" for a break or term range. */
export function formatDateRange(start, end) {
  const fmt = key => new Date(`${key}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return !end || end === start ? fmt(start) : `${fmt(start)} – ${fmt(end)}`
}

/** Meetings on one ISO weekday, earliest first. */
export function classesOnWeekday(meetings, weekday) {
  return meetings.filter(m => m.weekday === weekday).sort(byStart)
}

/**
 * Meetings that happen on the calendar date `date`: biweekly ones only on
 * their weeks, only inside each meeting's term, and none on a break day.
 */
export function classesOnDate(meetings, date, breaks = []) {
  if (breakOn(breaks, date)) return []
  const key = isoDate(date)
  return classesOnWeekday(meetings, isoWeekday(date)).filter(m => meetsInWeekOf(m, date) && inTerm(m, key))
}

/** Meetings grouped by weekday: { 1: [...], …, 7: [...] }. */
export function groupByWeekday(meetings) {
  const groups = Object.fromEntries(WEEKDAYS.map(d => [d.value, []]))
  for (const m of meetings) groups[m.weekday]?.push(m)
  for (const list of Object.values(groups)) list.sort(byStart)
  return groups
}

/**
 * The days to show as columns: always Mon–Fri, plus Sat/Sun only when a class
 * meets then.
 */
export function visibleWeekdays(meetings) {
  return WEEKDAYS.filter(d => d.value <= 5 || meetings.some(m => m.weekday === d.value))
}

/** Today's classes with their state at `now`: 'past', 'now' or 'later'. */
export function todaysClasses(meetings, now = new Date(), breaks = []) {
  const minutes = now.getHours() * 60 + now.getMinutes()
  return classesOnDate(meetings, now, breaks).map(m => ({
    ...m,
    state: minutes >= toMinutes(m.endTime) ? 'past'
      : minutes >= toMinutes(m.startTime) ? 'now'
      : 'later',
  }))
}

/** The class in progress and the next one today (either may be null). */
export function nowAndNext(meetings, now = new Date(), breaks = []) {
  const today = todaysClasses(meetings, now, breaks)
  return {
    current: today.find(m => m.state === 'now') ?? null,
    next:    today.find(m => m.state === 'later') ?? null,
  }
}

/** Form values → list of field errors (empty when valid). */
export function validateClass(form) {
  const errors = {}
  if (!form.course.trim()) errors.course = 'Course is required.'
  if (!form.weekdays.length) errors.weekdays = 'Pick at least one day.'
  if (!form.startTime) errors.startTime = 'Start time is required.'
  if (!form.endTime) errors.endTime = 'End time is required.'
  else if (form.startTime && toMinutes(form.endTime) <= toMinutes(form.startTime)) {
    errors.endTime = 'Must be after the start time.'
  }
  if (form.biweekly && !form.weekAnchor) errors.weekAnchor = 'Pick a date in a week it meets.'
  if (form.startsOn && form.endsOn && form.endsOn < form.startsOn) errors.endsOn = 'Must be on or after the first class.'
  return errors
}
