// Courses the user turned off in Settings (user_preferences.hidden_courses,
// migration 012). A hidden course's assignments and classes disappear from
// every view, reminder and Google Calendar; Brightspace skips new items for
// it. Nothing is deleted, so turning it back on restores everything.
//
// Plain JS, no imports, shared by the web app, Edge Functions and Vitest.

/** Same normalization as courseKey() in src/lib/courseColors.js. */
export function hiddenKey(course) {
  return String(course ?? '').toUpperCase().replace(/\s+/g, '')
}

/** "chem1101 " → "CHEM 1101"; null when it isn't a course code. */
export function normalizeCourseCode(input) {
  const m = /^\s*([A-Za-z]{4})\s*(\d{4})\s*$/.exec(String(input ?? ''))
  return m ? `${m[1].toUpperCase()} ${m[2]}` : null
}

/** True when `course` is one of the hidden courses. */
export function isHiddenCourse(course, hidden) {
  if (!hidden?.length || !course) return false
  const key = hiddenKey(course)
  return hidden.some(h => hiddenKey(h) === key)
}

/** `items` (anything with a `course`) minus hidden courses; same array when none are hidden. */
export function withoutHiddenCourses(items, hidden) {
  if (!hidden?.length) return items
  const keys = new Set(hidden.map(hiddenKey))
  return items.filter(item => !keys.has(hiddenKey(item.course)))
}
