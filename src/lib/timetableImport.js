// Carleton Central registration worksheet → weekly class meetings.
//
// The worksheet lists one registered section per line, e.g.
//   Already Registered  31556  ELEC 2501 B   Circuits and Signals  Mon Wed 13:05 to 14:25  0.50
// Copied from the browser the columns arrive separated by tabs or runs of
// spaces, so each line is matched as a whole rather than split into columns.
// Rule-based, runs on the device; nothing is sent anywhere until the user
// confirms the preview.

const DAY_NUMBERS = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }

const SECTION_LINE = new RegExp(
  '\\b(\\d{5})\\s+'                              // CRN
  + '([A-Z]{4})\\s?(\\d{4})\\s+'                 // subject + number
  + '([A-Z][A-Z0-9]{0,3})\\s+'                   // section
  + '(.*?)\\s*'                                  // course title
  + '((?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\s+)+)' // days
  + '(\\d{1,2}:\\d{2})\\s*to\\s*(\\d{1,2}:\\d{2})', // times
  'i',
)

/**
 * Guess the meeting type from the section code (Carleton convention):
 * A, B, C → lecture; L2, L8, L2E → lab; CT, BT → tutorial; B1 → lab group.
 */
export function kindForSection(section) {
  const s = section.toUpperCase()
  if (/^[A-Z]$/.test(s)) return 'lecture'
  if (/^L\d/.test(s)) return 'lab'
  if (/^[A-Z]T$/.test(s)) return 'tutorial'
  if (/^[A-Z]\d/.test(s)) return 'lab'
  return 'other'
}

const pad = time => time.padStart(5, '0')

/**
 * Parse pasted worksheet text. Returns
 * { classes: [{ crn, course, section, title, kind, weekdays, startTime, endTime }],
 *   skipped: [line] } — skipped lists lines that mention a course but have no
 * meeting time (e.g. "COOP 1000 A … Unscheduled").
 */
export function parseWorksheet(text) {
  const classes = []
  const skipped = []
  const seen = new Set()

  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) continue
    const m = SECTION_LINE.exec(line)
    if (!m) {
      if (/\b[A-Z]{4}\s?\d{4}\b/.test(line) && !skipped.includes(line)) skipped.push(line)
      continue
    }
    const [, crn, subject, number, section, title, days, start, end] = m
    const startTime = pad(start)
    const endTime   = pad(end)
    if (endTime <= startTime) { skipped.push(line); continue }
    // The same section pasted twice shouldn't become two classes.
    if (seen.has(crn)) continue
    seen.add(crn)

    classes.push({
      crn,
      course: `${subject.toUpperCase()} ${number}`,
      section: section.toUpperCase(),
      title: title.trim(),
      kind: kindForSection(section),
      weekdays: [...new Set(days.trim().split(/\s+/).map(d => DAY_NUMBERS[d.slice(0, 3).toLowerCase()]))].sort(),
      startTime,
      endTime,
    })
  }

  return { classes, skipped }
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }

const WEEK_HEADER = /Week Starting:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/gi

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The weekly timetable pasted under the worksheet ("Week Starting: September
 * 20, 2026" followed by a Sunday–Saturday grid, one block per week) shows
 * which sections skip weeks. Returns crn → 'YYYY-MM-DD' (a date the section
 * meets) for sections present in some of those weeks but missing in others.
 * Only weeks that contain at least one class count, so an empty pasted week
 * doesn't make everything biweekly. A one-off gap (a holiday) looks the same
 * as a biweekly class, so the result is a suggestion the user confirms.
 */
export function detectBiweekly(text, classes) {
  const weeks = []
  const headers = [...String(text).matchAll(WEEK_HEADER)]
  headers.forEach((h, i) => {
    const month = MONTHS[h[1].slice(0, 3).toLowerCase()]
    if (month === undefined) return
    const body = text.slice(h.index + h[0].length, headers[i + 1]?.index ?? text.length)
    weeks.push({ start: new Date(Number(h[3]), month, Number(h[2])), body })
  })

  const codeOf = c => new RegExp(`\\b${c.course.replace(' ', '\\s?')}\\s+${c.section}\\b`, 'i')
  const active = weeks.filter(w => classes.some(c => codeOf(c).test(w.body)))
  const anchors = {}
  if (active.length < 2) return anchors

  for (const c of classes) {
    const present = active.filter(w => codeOf(c).test(w.body))
    if (!present.length || present.length === active.length) continue
    // Weeks start on Sunday in the timetable; ISO weekday 1 = Monday.
    const d = new Date(present[0].start)
    d.setDate(d.getDate() + (c.weekdays[0] % 7))
    anchors[c.crn] = isoDate(d)
  }
  return anchors
}

/** One class_meetings row per weekday, minus meetings already in the schedule. */
export function toMeetings(classes, existing = []) {
  const key = m => `${m.course.replace(/\s+/g, '').toUpperCase()}|${m.weekday}|${m.startTime}|${m.endTime}`
  const have = new Set(existing.map(key))
  const rows = []
  for (const c of classes) {
    for (const weekday of c.weekdays) {
      const row = {
        course: c.course, kind: c.kind, weekday, startTime: c.startTime, endTime: c.endTime, location: '',
        weekAnchor: c.weekAnchor ?? null,
      }
      if (!have.has(key(row))) {
        have.add(key(row))
        rows.push(row)
      }
    }
  }
  return rows
}
