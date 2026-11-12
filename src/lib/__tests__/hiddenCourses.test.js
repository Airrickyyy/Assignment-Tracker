import { describe, it, expect } from 'vitest'
import {
  isHiddenCourse, normalizeCourseCode, withoutHiddenCourses,
} from '../../../supabase/functions/_shared/hiddenCourses.js'

describe('hidden courses', () => {
  it('normalizes typed course codes', () => {
    expect(normalizeCourseCode(' chem1101 ')).toBe('CHEM 1101')
    expect(normalizeCourseCode('CHEM 1101')).toBe('CHEM 1101')
    expect(normalizeCourseCode('chemistry')).toBeNull()
    expect(normalizeCourseCode('CHEM 110')).toBeNull()
  })

  it('matches courses ignoring case and spaces', () => {
    expect(isHiddenCourse('chem 1101', ['CHEM 1101'])).toBe(true)
    expect(isHiddenCourse('CHEM1101', ['CHEM 1101'])).toBe(true)
    expect(isHiddenCourse('CHEM 1102', ['CHEM 1101'])).toBe(false)
    expect(isHiddenCourse('', ['CHEM 1101'])).toBe(false)
    expect(isHiddenCourse('CHEM 1101', undefined)).toBe(false)
  })

  it('filters assignments and classes, keeping the array when nothing is hidden', () => {
    const items = [{ course: 'CHEM 1101' }, { course: 'SYSC 2310' }, { course: '' }]
    expect(withoutHiddenCourses(items, ['CHEM 1101'])).toEqual([{ course: 'SYSC 2310' }, { course: '' }])
    expect(withoutHiddenCourses(items, [])).toBe(items)
  })
})
