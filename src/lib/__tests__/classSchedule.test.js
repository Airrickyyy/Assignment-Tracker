import { describe, it, expect } from 'vitest'
import {
  breakOn, classesOnDate, formatDateRange, formatTime, groupByWeekday, isoDate, isoWeekday, meetsInWeekOf, nowAndNext,
  sortBreaks, termState, todaysClasses, validateBreak, validateClass, visibleWeekdays,
} from '../classSchedule'

function meeting(overrides = {}) {
  return {
    id: 'm1', course: 'SYSC 2310', kind: 'lecture', weekday: 2,
    startTime: '10:05', endTime: '11:25', location: 'MC 4359',
    ...overrides,
  }
}

// Tuesday 2026-11-03 at the given local time.
function tuesdayAt(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(2026, 10, 3, h, m)
}

describe('time helpers', () => {
  it('uses ISO weekdays (Sunday = 7)', () => {
    expect(isoWeekday(new Date(2026, 10, 1))).toBe(7) // Sun
    expect(isoWeekday(new Date(2026, 10, 2))).toBe(1) // Mon
  })

  it('formats 12-hour times', () => {
    expect(formatTime('00:30')).toBe('12:30 AM')
    expect(formatTime('10:05')).toBe('10:05 AM')
    expect(formatTime('12:00')).toBe('12:00 PM')
    expect(formatTime('14:35')).toBe('2:35 PM')
  })
})

describe('week layout', () => {
  it('groups by weekday, earliest first', () => {
    const groups = groupByWeekday([
      meeting({ id: 'b', startTime: '13:00', endTime: '14:00' }),
      meeting({ id: 'a' }),
      meeting({ id: 'c', weekday: 4 }),
    ])
    expect(groups[2].map(m => m.id)).toEqual(['a', 'b'])
    expect(groups[4].map(m => m.id)).toEqual(['c'])
    expect(groups[1]).toEqual([])
  })

  it('shows weekends only when a class meets then', () => {
    expect(visibleWeekdays([meeting()]).map(d => d.short)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    expect(visibleWeekdays([meeting({ weekday: 6 })]).map(d => d.short)).toContain('Sat')
  })
})

describe('today and now/next', () => {
  const week = [
    meeting(),
    meeting({ id: 'lab', course: 'ELEC 2501', kind: 'lab', startTime: '14:35', endTime: '17:25' }),
    meeting({ id: 'wed', weekday: 3 }),
  ]

  it("lists only today's classes with their state", () => {
    const today = todaysClasses(week, tuesdayAt('10:30'))
    expect(today.map(m => [m.id, m.state])).toEqual([['m1', 'now'], ['lab', 'later']])
  })

  it('a class ends at its end time', () => {
    expect(todaysClasses(week, tuesdayAt('11:25'))[0].state).toBe('past')
  })

  it('finds the current and next class', () => {
    expect(nowAndNext(week, tuesdayAt('10:30'))).toMatchObject({ current: { id: 'm1' }, next: { id: 'lab' } })
    expect(nowAndNext(week, tuesdayAt('12:00'))).toMatchObject({ current: null, next: { id: 'lab' } })
    expect(nowAndNext(week, tuesdayAt('18:00'))).toEqual({ current: null, next: null })
  })
})

describe('every other week', () => {
  // SYSC 2310 L2E: Tuesdays 8:35, in the week of Sun Sep 20, 2026 (meets Tue Sep 22).
  const lab = meeting({ id: 'lab', kind: 'lab', startTime: '08:35', endTime: '11:25', weekAnchor: '2026-09-22' })

  it('meets in the anchor week and every second week after', () => {
    expect(meetsInWeekOf(lab, new Date(2026, 8, 22))).toBe(true)   // Tue Sep 22
    expect(meetsInWeekOf(lab, new Date(2026, 8, 29))).toBe(false)  // Tue Sep 29
    expect(meetsInWeekOf(lab, new Date(2026, 9, 6))).toBe(true)    // Tue Oct 6
    expect(meetsInWeekOf(lab, new Date(2026, 10, 3))).toBe(true)   // Tue Nov 3 (across the DST change)
    expect(meetsInWeekOf(lab, new Date(2026, 8, 15))).toBe(false)  // Tue Sep 15, the week before
    expect(meetsInWeekOf(lab, new Date(2026, 8, 20))).toBe(false)  // Sun Sep 20 counts with the week before (Mon–Sun weeks)
  })

  it("only shows in today's classes on its weeks", () => {
    expect(todaysClasses([lab], new Date(2026, 9, 6, 7, 0)).map(m => m.id)).toEqual(['lab'])
    expect(todaysClasses([lab], new Date(2026, 9, 13, 7, 0))).toEqual([])
  })

  it('weekly classes meet every week', () => {
    expect(meetsInWeekOf(meeting(), new Date(2026, 8, 29))).toBe(true)
  })
})

describe('validateClass', () => {
  const ok = { course: 'SYSC 2310', weekdays: [2, 4], startTime: '10:05', endTime: '11:25' }

  it('accepts a complete class', () => {
    expect(validateClass(ok)).toEqual({})
  })

  it('needs a date for an every-other-week class', () => {
    expect(validateClass({ ...ok, biweekly: true, weekAnchor: '' })).toHaveProperty('weekAnchor')
    expect(validateClass({ ...ok, biweekly: true, weekAnchor: '2026-09-22' })).toEqual({})
  })

  it('needs a course, a day and times in order', () => {
    expect(validateClass({ ...ok, course: ' ' })).toHaveProperty('course')
    expect(validateClass({ ...ok, weekdays: [] })).toHaveProperty('weekdays')
    expect(validateClass({ ...ok, endTime: '10:05' })).toHaveProperty('endTime')
    expect(validateClass({ ...ok, startTime: '' })).toHaveProperty('startTime')
  })
})

describe('term dates and days off (migration 013)', () => {
  // tuesdayAt() is Tue 2026-11-03.
  it('only shows a class inside its term', () => {
    const m = meeting({ startsOn: '2026-09-08', endsOn: '2026-12-08' })
    expect(todaysClasses([m], tuesdayAt('09:00'))).toHaveLength(1)
    expect(todaysClasses([meeting({ startsOn: '2026-11-04' })], tuesdayAt('09:00'))).toHaveLength(0)
    expect(todaysClasses([meeting({ endsOn: '2026-11-02' })], tuesdayAt('09:00'))).toHaveLength(0)
    // First and last day count.
    expect(todaysClasses([meeting({ startsOn: '2026-11-03', endsOn: '2026-11-03' })], tuesdayAt('09:00'))).toHaveLength(1)
  })

  it('reports upcoming / ended terms', () => {
    const now = tuesdayAt('09:00')
    expect(termState(meeting({ startsOn: '2027-01-06' }), now)).toBe('upcoming')
    expect(termState(meeting({ endsOn: '2026-10-01' }), now)).toBe('ended')
    expect(termState(meeting(), now)).toBeNull()
  })

  it('has no classes on a day off', () => {
    const breaks = [{ label: 'Reading week', start: '2026-11-02', end: '2026-11-06' }]
    const now = tuesdayAt('10:30')
    expect(breakOn(breaks, now)?.label).toBe('Reading week')
    expect(todaysClasses([meeting()], now, breaks)).toEqual([])
    expect(nowAndNext([meeting()], now, breaks)).toEqual({ current: null, next: null })
    expect(classesOnDate([meeting()], new Date(2026, 10, 10), breaks)).toHaveLength(1)
  })

  it('validates term and day-off forms', () => {
    const base = { course: 'X', weekdays: [1], startTime: '10:00', endTime: '11:00', biweekly: false }
    expect(validateClass({ ...base, startsOn: '2026-12-01', endsOn: '2026-09-01' }).endsOn).toBeTruthy()
    expect(validateClass({ ...base, startsOn: '2026-09-01', endsOn: '' })).toEqual({})
    expect(validateBreak({ label: '', start: '', end: '' }).start).toBeTruthy()
    expect(validateBreak({ label: '', start: '2026-10-30', end: '2026-10-26' }).end).toBeTruthy()
    expect(validateBreak({ label: 'Thanksgiving', start: '2026-10-12', end: '' })).toEqual({})
  })

  it('sorts and formats ranges', () => {
    const sorted = sortBreaks([{ start: '2026-12-01', end: '2026-12-01' }, { start: '2026-10-12', end: '2026-10-12' }])
    expect(sorted[0].start).toBe('2026-10-12')
    expect(formatDateRange('2026-10-26', '2026-10-30')).toBe('Oct 26 – Oct 30')
    expect(formatDateRange('2026-10-12', '2026-10-12')).toBe('Oct 12')
    expect(isoDate(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})
