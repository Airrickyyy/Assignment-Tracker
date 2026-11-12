import { describe, it, expect } from 'vitest'
import { extractPriorityFlag, parseQuickAdd } from '../quickAddParser'

// 2026-10-29 is a Thursday.
const TODAY = '2026-10-29'
const COURSES = ['ELEC 2501', 'SYSC 2310', 'MATH 1005', 'CHEM 1101']

const parse = text => parseQuickAdd(text, { today: TODAY, courses: COURSES })

describe('parseQuickAdd', () => {
  it('reads the examples from the plan', () => {
    expect(parse('lab report due fri ELEC 2501')).toMatchObject({
      title: 'Lab report', course: 'ELEC 2501', dueDate: '2026-10-30', priority: null,
    })
    expect(parse('essay tomorrow high')).toMatchObject({
      title: 'Essay', dueDate: '2026-10-30', priority: 'high',
    })
    expect(parse('quiz 3 nov 12 SYSC 2310 2h')).toMatchObject({
      title: 'Quiz 3', course: 'SYSC 2310', dueDate: '2026-11-12', estimatedHours: 2,
    })
  })

  describe('dates', () => {
    it.each([
      ['today', '2026-10-29'],
      ['tonight', '2026-10-29'],
      ['tmrw', '2026-10-30'],
      ['thu', '2026-11-05'],      // a weekday is never today
      ['monday', '2026-11-02'],
      ['this sat', '2026-10-31'],
      ['next fri', '2026-11-06'],
      ['next week', '2026-11-05'],
      ['in 3 days', '2026-11-01'],
      ['in 2 weeks', '2026-11-12'],
      ['in a week', '2026-11-05'],
      ['dec 1st', '2026-12-01'],
      ['1 december', '2026-12-01'],
      ['oct 2', '2027-10-02'],    // already passed this year
      ['11/12', '2026-11-12'],
      ['2026-12-24', '2026-12-24'],
    ])('"essay %s" → %s', (phrase, date) => {
      const r = parse(`essay ${phrase}`)
      expect(r.dueDate).toBe(date)
      expect(r.title).toBe('Essay')
    })

    it('ignores impossible dates', () => {
      expect(parse('essay feb 30').dueDate).toBeNull()
      expect(parse('essay 13/40').dueDate).toBeNull()
    })

    it('drops "due" / "by" before a date and a dangling "due"', () => {
      expect(parse('report by monday').title).toBe('Report')
      expect(parse('report due').title).toBe('Report')
    })

    it('uses the first date only', () => {
      expect(parse('essay fri tomorrow').dueDate).toBe('2026-10-30')
    })
  })

  describe('courses', () => {
    it('matches known courses however they are typed', () => {
      expect(parse('lab elec2501').course).toBe('ELEC 2501')
      expect(parse('lab Elec 2501').course).toBe('ELEC 2501')
    })

    it('matches a subject alone when only one course has it', () => {
      expect(parse('math quiz fri')).toMatchObject({ course: 'MATH 1005', title: 'Quiz' })
    })

    it('formats unknown course codes', () => {
      expect(parse('reading phil1100').course).toBe('PHIL 1100')
    })

    it('leaves ordinary words alone', () => {
      expect(parse('lab report').course).toBeNull()
    })
  })

  describe('priority', () => {
    it.each([
      ['!high', 'high'], ['!low', 'low'], ['!!', 'high'], ['p3', 'low'],
      ['urgent', 'high'], ['high priority', 'high'], ['medium', 'medium'],
    ])('"%s" → %s', (word, priority) => {
      expect(parse(`essay ${word}`).priority).toBe(priority)
    })

    it('keeps "low" inside a title', () => {
      expect(parse('low pass filter lab fri')).toMatchObject({ title: 'Low pass filter lab', priority: null })
    })
  })

  describe('estimates and times', () => {
    it.each([['2h', 2], ['1.5h', 1.5], ['90m', 1.5], ['1h30', 1.5], ['3 hours', 3], ['45min', 0.8]])(
      '"%s" → %s h', (word, hours) => {
        expect(parse(`essay ${word}`).estimatedHours).toBe(hours)
      },
    )

    it('keeps times as the due time, out of the title', () => {
      expect(parse('lab due fri 11:59pm')).toMatchObject({ title: 'Lab', dueDate: '2026-10-30', dueTime: '23:59' })
      expect(parse('lab fri at 5pm')).toMatchObject({ title: 'Lab', dueTime: '17:00' })
    })

    it.each([['9am', '09:00'], ['12am', '00:00'], ['12pm', '12:00'], ['8:30pm', '20:30'], ['17:05', '17:05'], ['noon', '12:00'], ['midnight', '23:59']])(
      '"%s" → %s', (word, clock) => {
        expect(parse(`quiz tmrw ${word}`).dueTime).toBe(clock)
      },
    )

    it('ignores impossible times', () => {
      expect(parse('quiz 13pm').dueTime).toBeNull()
    })
  })

  describe('phrasing', () => {
    it('uses the words after "called" as the title', () => {
      expect(parse('this event for tomorrow called Test 1 !high')).toMatchObject({
        title: 'Test 1', dueDate: '2026-10-30', priority: 'high',
      })
      expect(parse('quiz titled Chapter 4 review fri')).toMatchObject({ title: 'Chapter 4 review', dueDate: '2026-10-30' })
    })

    it('handles the short form of the same thing', () => {
      expect(parse('Test 1 tomorrow !high')).toMatchObject({ title: 'Test 1', dueDate: '2026-10-30', priority: 'high' })
    })

    it('drops "for" before a date and a leading "add"', () => {
      expect(parse('add essay for fri')).toMatchObject({ title: 'Essay', dueDate: '2026-10-30' })
    })

    it('keeps "called" when nothing follows it', () => {
      expect(parse('lab called').title).toBe('Lab called')
    })
  })

  it('returns a null title when only details were typed', () => {
    expect(parse('fri ELEC 2501').title).toBeNull()
  })

  it('lists what it understood, in order', () => {
    const { matches } = parse('lab fri ELEC 2501 !high')
    expect(matches.map(m => m.type)).toEqual(['date', 'course', 'priority'])
    expect(matches[1].text).toBe('ELEC 2501')
  })
})

describe('extractPriorityFlag', () => {
  it.each([
    ['Test 1 !high', 'Test 1', 'high'],
    ['!low Reading', 'Reading', 'low'],
    ['Lab !! report', 'Lab report', 'high'],
    ['Essay !medium', 'Essay', 'medium'],
  ])('"%s" → "%s", %s', (input, title, priority) => {
    expect(extractPriorityFlag(input)).toEqual({ title, priority })
  })

  it('leaves titles without a flag alone', () => {
    expect(extractPriorityFlag('High voltage lab')).toEqual({ title: 'High voltage lab', priority: null })
    expect(extractPriorityFlag('Wow!high')).toEqual({ title: 'Wow!high', priority: null })
  })
})
