// Natural-language quick add: "lab report due fri ELEC 2501 2h !high" →
// { title, course, dueDate, dueTime, priority, estimatedHours }. Rule-based, runs on
// the device, no AI. Dates follow the app-wide 'YYYY-MM-DD' local-time
// convention (see quickPanel.js). Anything not recognised stays in the title,
// and the Quick add form shows the result so it can be corrected before saving.

import { shiftDays } from './quickPanel'
import { courseKey } from './courseColors'

const WEEKDAYS = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
}

const PRIORITY_WORDS = { high: 'high', urgent: 'high', med: 'medium', medium: 'medium', low: 'low' }
const PRIORITY_FLAGS = { '!high': 'high', '!!': 'high', '!med': 'medium', '!medium': 'medium', '!low': 'low', p1: 'high', p2: 'medium', p3: 'low' }

/** Words that only connect a date to the title ("due fri", "by monday", "for tomorrow"). */
const DATE_FILLERS = new Set(['due', 'by', 'on', 'for'])

/** "… called Test 1": everything after the marker is the title. */
const TITLE_MARKERS = new Set(['called', 'titled', 'named'])

/** Leading command words: "add lab report fri". */
const LEADING_FILLERS = new Set(['add', 'new'])

const COURSE_CODE = /^([a-z]{3,4})(\d{4})$/

function dayOfWeek(dateStr) {
  return new Date(dateStr + 'T00:00:00').getDay()
}

function pad(n) {
  return String(n).padStart(2, '0')
}

/** month/day in the current year, or next year once it has passed. */
function upcomingMonthDay(today, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const year = Number(today.slice(0, 4))
  for (const y of [year, year + 1]) {
    const d = new Date(y, month - 1, day)
    if (d.getMonth() !== month - 1) return null // e.g. Feb 30
    const str = `${y}-${pad(month)}-${pad(day)}`
    if (str >= today) return str
  }
  return null
}

/** Soonest date after today (1–7 days ahead) that falls on `weekday`. */
function nextWeekday(today, weekday) {
  const ahead = ((weekday - dayOfWeek(today) + 7) % 7) || 7
  return shiftDays(today, ahead)
}

function dayNumber(token) {
  const m = /^(\d{1,2})(st|nd|rd|th)?$/.exec(token)
  return m ? Number(m[1]) : null
}

// Each matcher looks at tokens[i...] (lowercase) and returns
// { length, value } when it recognises something there.

function matchDate(t, i, today) {
  const a = t[i], b = t[i + 1], c = t[i + 2]
  if (a === 'today' || a === 'tonight') return { length: 1, value: today }
  if (['tomorrow', 'tmr', 'tmrw'].includes(a)) return { length: 1, value: shiftDays(today, 1) }
  if (a in WEEKDAYS) return { length: 1, value: nextWeekday(today, WEEKDAYS[a]) }
  if ((a === 'next' || a === 'this') && b in WEEKDAYS) {
    const date = nextWeekday(today, WEEKDAYS[b])
    return { length: 2, value: a === 'next' ? shiftDays(date, 7) : date }
  }
  if (a === 'next' && b === 'week') return { length: 2, value: shiftDays(today, 7) }
  if (a === 'in' && (b === 'a' || b === '1') && (c === 'week' || c === 'day')) {
    return { length: 3, value: shiftDays(today, c === 'week' ? 7 : 1) }
  }
  if (a === 'in' && /^\d{1,3}$/.test(b ?? '') && /^(days?|weeks?)$/.test(c ?? '')) {
    const n = Number(b) * (c.startsWith('week') ? 7 : 1)
    return { length: 3, value: shiftDays(today, n) }
  }
  if (a in MONTHS && dayNumber(b ?? '') != null) {
    const value = upcomingMonthDay(today, MONTHS[a], dayNumber(b))
    if (value) return { length: 2, value }
  }
  // "12 nov", but not the "3" in "quiz 3 nov 12" (that's Nov 12).
  if (dayNumber(a) != null && b in MONTHS && dayNumber(c ?? '') == null) {
    const value = upcomingMonthDay(today, MONTHS[b], dayNumber(a))
    if (value) return { length: 2, value }
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a)
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    if (d.getDate() === Number(m[3])) return { length: 1, value: a }
  }
  // Month/day, as phones and Brightspace show it in Canada and the US.
  m = /^(\d{1,2})\/(\d{1,2})$/.exec(a)
  if (m) {
    const value = upcomingMonthDay(today, Number(m[1]), Number(m[2]))
    if (value) return { length: 1, value }
  }
  return null
}

const pad2 = n => String(n).padStart(2, '0')

/** '5pm' / '11:59pm' / '17:00' / 'noon' / 'midnight' → 'HH:MM' (24 h). */
function toClock(word) {
  if (word === 'noon') return '12:00'
  // A deadline "at midnight" means the end of that day, not its start.
  if (word === 'midnight') return '23:59'
  let m = /^(\d{1,2})(?::(\d{2}))?(am|pm)$/.exec(word)
  if (m) {
    const h = Number(m[1]), min = Number(m[2] ?? 0)
    if (h < 1 || h > 12 || min > 59) return null
    return `${pad2((h % 12) + (m[3] === 'pm' ? 12 : 0))}:${pad2(min)}`
  }
  m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(word)
  return m ? `${pad2(m[1])}:${m[2]}` : null
}

function matchTime(t, i) {
  const clock = toClock(t[i])
  if (clock) return { length: 1, value: clock }
  if (t[i] === 'at' && t[i + 1] && toClock(t[i + 1])) return { length: 2, value: toClock(t[i + 1]) }
  return null
}

function matchEstimate(t, i) {
  const a = t[i]
  let m = /^(\d+(?:\.\d+)?)(h|hr|hrs|hour|hours)$/.exec(a)
  if (m) return { length: 1, value: Number(m[1]) }
  m = /^(\d+)h(\d+)m?$/.exec(a)
  if (m) return { length: 1, value: Number(m[1]) + Number(m[2]) / 60 }
  m = /^(\d+)(m|min|mins|minutes)$/.exec(a)
  if (m) return { length: 1, value: Number(m[1]) / 60 }
  if (/^\d+(\.\d+)?$/.test(a) && /^(h|hr|hrs|hours?)$/.test(t[i + 1] ?? '')) {
    return { length: 2, value: Number(a) }
  }
  return null
}

function matchPriority(t, i, isLast) {
  const a = t[i]
  if (a in PRIORITY_FLAGS) return { length: 1, value: PRIORITY_FLAGS[a] }
  if (a in PRIORITY_WORDS && t[i + 1] === 'priority') return { length: 2, value: PRIORITY_WORDS[a] }
  if (a === 'urgent') return { length: 1, value: 'high' }
  // A bare "high"/"low" only at the very end, so "low pass filter lab" stays a title.
  if (isLast && a in PRIORITY_WORDS) return { length: 1, value: PRIORITY_WORDS[a] }
  return null
}

function matchCourse(t, i, courses) {
  const byKey = new Map(courses.map(c => [courseKey(c), c]))
  const a = t[i], b = t[i + 1]
  const joined = /^[a-z]{3,4}$/.test(a) && /^\d{4}$/.test(b ?? '') ? a + b : null
  const code = joined ?? (COURSE_CODE.test(a) ? a : null)
  if (code) {
    const known = byKey.get(courseKey(code))
    const m = COURSE_CODE.exec(code)
    return { length: joined ? 2 : 1, value: known ?? `${m[1].toUpperCase()} ${m[2]}` }
  }
  // "elec" alone, when exactly one known course has that subject.
  if (/^[a-z]{3,4}$/.test(a)) {
    const subject = a.toUpperCase()
    const hits = courses.filter(c => courseKey(c).startsWith(subject) && /^\d/.test(courseKey(c).slice(subject.length)))
    if (hits.length === 1) return { length: 1, value: hits[0] }
  }
  return null
}

/**
 * Parse one line. `today` is 'YYYY-MM-DD'; `courses` are the user's known
 * course names (used to match "ELEC" or "elec2501" to "ELEC 2501").
 * Fields that weren't found are null. `matches` lists what was recognised,
 * in order, for the "Understood:" hint.
 */
export function parseQuickAdd(text, { today, courses = [] }) {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const t = words.map(w => w.toLowerCase().replace(/[,;]$/, ''))
  const used = Array.from({ length: words.length }, () => false)
  const result = { title: null, course: null, dueDate: null, priority: null, estimatedHours: null, dueTime: null }
  const matches = []

  const take = (i, length, type, value) => {
    for (let k = i; k < i + length; k++) used[k] = true
    matches.push({ type, value, text: words.slice(i, i + length).join(' ') })
  }

  for (let i = 0; i < t.length; i++) {
    if (used[i]) continue
    const isLast = i === t.length - 1
    let hit
    if (!result.dueDate && (hit = matchDate(t, i, today))) {
      result.dueDate = hit.value
      take(i, hit.length, 'date', hit.value)
      if (i > 0 && !used[i - 1] && DATE_FILLERS.has(t[i - 1])) used[i - 1] = true
    } else if (!result.dueTime && (hit = matchTime(t, i))) {
      result.dueTime = hit.value
      take(i, hit.length, 'time', hit.value)
    } else if (!result.estimatedHours && (hit = matchEstimate(t, i))) {
      result.estimatedHours = Math.round(hit.value * 10) / 10
      take(i, hit.length, 'estimate', result.estimatedHours)
    } else if (!result.priority && (hit = matchPriority(t, i, isLast))) {
      result.priority = hit.value
      take(i, hit.length, 'priority', hit.value)
    } else if (!result.course && (hit = matchCourse(t, i, courses))) {
      result.course = hit.value
      take(i, hit.length, 'course', hit.value)
    }
  }

  // "this event for tomorrow called Test 1": the words after the marker are
  // the title, the description before it is dropped.
  const marker = t.findIndex((w, i) => !used[i] && TITLE_MARKERS.has(w))
  const afterMarker = marker >= 0 && t.some((_, i) => i > marker && !used[i])
  let rest = words.filter((_, i) => !used[i] && (!afterMarker || i > marker))
  while (rest.length > 1 && LEADING_FILLERS.has(rest[0].toLowerCase())) rest = rest.slice(1)
  // A trailing "due" with no date after it ("essay due") is filler too.
  while (rest.length && DATE_FILLERS.has(rest[rest.length - 1].toLowerCase())) rest.pop()
  const title = rest.join(' ').replace(/^[-–—:,\s]+|[-–—:,\s]+$/g, '')
  result.title = title ? title[0].toUpperCase() + title.slice(1) : null

  return { ...result, matches }
}

const PRIORITY_FLAG = /(^|\s)(!high|!!|!medium|!med|!low)(?=\s|$)/i

/**
 * Pulls a priority flag out of a plain title ("Test 1 !high" → "Test 1",
 * high). Only the explicit "!" forms, so ordinary words are never touched.
 */
export function extractPriorityFlag(title) {
  const m = PRIORITY_FLAG.exec(title)
  if (!m) return { title, priority: null }
  return {
    title:    title.replace(m[0], ' ').replace(/\s+/g, ' ').trim(),
    priority: PRIORITY_FLAGS[m[2].toLowerCase()],
  }
}
