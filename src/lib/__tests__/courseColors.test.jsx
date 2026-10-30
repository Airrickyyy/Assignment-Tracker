import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import {
  COURSE_PALETTE,
  CourseColorsProvider,
  CourseSwatch,
  colorForCourse,
  courseKey,
  ensureCourseColors,
  listCourses,
} from '../courseColors'

describe('courseKey / listCourses', () => {
  it('treats spacing and case variants as one course', () => {
    expect(courseKey(' sysc  2310 ')).toBe('SYSC2310')
    expect(courseKey('SYSC2310')).toBe('SYSC2310')
  })

  it('lists distinct courses, sorted, skipping blanks', () => {
    const list = listCourses([
      { course: 'SYSC 2310' }, { course: 'COOP 1000' }, { course: 'sysc2310' }, { course: '' }, { course: '  ' },
    ])
    expect(list).toEqual(['COOP 1000', 'SYSC 2310'])
  })
})

describe('ensureCourseColors', () => {
  it('assigns slots in order to new courses', () => {
    expect(ensureCourseColors({}, ['COOP 1000', 'SYSC 1006', 'SYSC 2310']))
      .toEqual({ COOP1000: 0, SYSC1006: 1, SYSC2310: 2 })
  })

  it('keeps existing colors and fills the first free slot', () => {
    const saved = { SYSC2310: 0, SYSC1006: 2 }
    expect(ensureCourseColors(saved, ['ELEC 2501', 'SYSC 1006', 'SYSC 2310']))
      .toEqual({ SYSC2310: 0, SYSC1006: 2, ELEC2501: 1 })
  })

  it('returns the same object when nothing is new (no needless saves)', () => {
    const saved = { SYSC2310: 0 }
    expect(ensureCourseColors(saved, ['SYSC 2310'])).toBe(saved)
  })

  // Regression: a new object here made App's course-color effect save
  // preferences in an endless loop (6.5 GB of Supabase egress, Oct 2026).
  it('returns the same object when all slots are taken and more courses exist', () => {
    const full = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`C${i}1000`, i]))
    const courses = [...Object.keys(full), 'EXTRA 1000', 'MORE 2000']
    const first = ensureCourseColors(full, courses)
    expect(first).toBe(full)
    expect(ensureCourseColors(first, courses)).toBe(first)
  })

  it('never repeats a color: courses past the eighth get none', () => {
    const courses = Array.from({ length: 10 }, (_, i) => `COUR ${1000 + i}`)
    const map = ensureCourseColors({}, courses)
    expect(Object.keys(map)).toHaveLength(COURSE_PALETTE.length)
    expect(colorForCourse(map, 'COUR 1009')).toBeNull()
  })
})

describe('CourseSwatch', () => {
  it('renders the course color, or nothing without one', () => {
    const { container } = render(
      <CourseColorsProvider value={{ SYSC2310: 1 }}>
        <CourseSwatch course="SYSC 2310" />
        <CourseSwatch course="MATH 1005" />
      </CourseColorsProvider>,
    )
    const swatches = container.querySelectorAll('.course-swatch')
    expect(swatches).toHaveLength(1)
    expect(swatches[0].style.background).toBe('rgb(235, 104, 52)') // #eb6834
  })
})
