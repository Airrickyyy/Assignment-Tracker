import { createContext, createElement, useContext } from 'react'

// Course color coding. Each course gets one slot of a fixed categorical
// palette (dataviz reference palette, validated 2026-10-14 against the card
// surface #faf5ee: CVD and normal-vision separation pass; slots 2–5 are under
// 3:1 contrast, so the color is always shown next to the course name, never
// alone). Slots are assigned in order and saved to the user's preferences, so
// a course keeps its color when other courses are added or removed.
export const COURSE_PALETTE = [
  { name: 'Blue',    hex: '#2a78d6' },
  { name: 'Orange',  hex: '#eb6834' },
  { name: 'Aqua',    hex: '#1baf7a' },
  { name: 'Yellow',  hex: '#eda100' },
  { name: 'Magenta', hex: '#e87ba4' },
  { name: 'Green',   hex: '#008300' },
  { name: 'Violet',  hex: '#6250d6' },
  { name: 'Red',     hex: '#e34948' },
]

/** "SYSC 2310", "sysc2310" and " SYSC  2310 " are the same course. */
export function courseKey(course) {
  return (course ?? '').toUpperCase().replace(/\s+/g, '')
}

/** Distinct course names from assignments, first spelling wins, sorted. */
export function listCourses(assignments) {
  const byKey = new Map()
  for (const a of assignments) {
    const key = courseKey(a.course)
    if (key && !byKey.has(key)) byKey.set(key, a.course.trim())
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b))
}

/**
 * Give every course without a saved color the next unused palette slot
 * (alphabetical among the new ones). When all eight are taken, further
 * courses get no color rather than a repeated one.
 * Returns the same object when nothing changed.
 */
export function ensureCourseColors(saved, courses) {
  const map = saved ?? {}
  const missing = courses.filter(c => !(courseKey(c) in map))
  if (!missing.length) return map

  const used = new Set(Object.values(map))
  const next = { ...map }
  let added = 0
  for (const course of missing) {
    const slot = COURSE_PALETTE.findIndex((_, i) => !used.has(i))
    if (slot < 0) break
    next[courseKey(course)] = slot
    used.add(slot)
    added++
  }
  // With every slot taken, nothing changed: returning a new object here made
  // App's course-color effect save preferences in an endless loop.
  return added ? next : map
}

/** Hex color for a course, or null when it has none. */
export function colorForCourse(map, course) {
  const slot = map?.[courseKey(course)]
  return Number.isInteger(slot) ? (COURSE_PALETTE[slot]?.hex ?? null) : null
}

// ── React ────────────────────────────────────────────────────────────────────

const CourseColorsContext = createContext({})

export function CourseColorsProvider({ value, children }) {
  return createElement(CourseColorsContext.Provider, { value: value ?? {} }, children)
}

export function useCourseColors() {
  return useContext(CourseColorsContext)
}

export function useCourseColor(course) {
  return colorForCourse(useCourseColors(), course)
}

/** Small color swatch for a course; renders nothing when it has no color. */
export function CourseSwatch({ course }) {
  const color = useCourseColor(course)
  if (!color) return null
  return createElement('span', {
    className: 'course-swatch',
    style: { background: color },
    'aria-hidden': 'true',
  })
}
