import { describe, it, expect } from 'vitest'
import { detectBiweekly, kindForSection, parseWorksheet, toMeetings } from '../timetableImport'

// Shape of a Carleton Central registration worksheet copied from the browser
// (columns separated by runs of spaces; tabs work the same).
const WORKSHEET = `
     Already Registered    31255    COOP 1000 A    Co-op    Unscheduled    0.00
     Already Registered    31556    ELEC 2501 B    Circuits and Signals    Mon Wed 13:05 to 14:25    0.50
     Already Registered    31565    ELEC 2501 L8    Circuits and Signals    Fri 08:35 to 11:25    0.00
     Already Registered    33130    MATH 1005 CT    Diff. Eqs. & Series Eng. & Phy    Thu 08:35 to 09:25    0.00
     Already Registered    34458    SYSC 1006 B1    Fndn. Imperative Programming    Tue 14:35 to 16:25    0.00
`

describe('parseWorksheet', () => {
  it('reads each scheduled section', () => {
    const { classes } = parseWorksheet(WORKSHEET)
    expect(classes).toHaveLength(4)
    expect(classes[0]).toEqual({
      crn: '31556', course: 'ELEC 2501', section: 'B', title: 'Circuits and Signals',
      kind: 'lecture', weekdays: [1, 3], startTime: '13:05', endTime: '14:25',
    })
  })

  it('lists unscheduled sections as skipped', () => {
    const { skipped } = parseWorksheet(WORKSHEET)
    expect(skipped).toHaveLength(1)
    expect(skipped[0]).toContain('COOP 1000 A')
  })

  it('accepts tab-separated columns and single-digit hours', () => {
    const { classes } = parseWorksheet('Registered\t31556\tELEC 2501 B\tCircuits\tTue Thu\t8:35 to 9:55\t0.50')
    expect(classes[0]).toMatchObject({ weekdays: [2, 4], startTime: '08:35', endTime: '09:55' })
  })

  it('ignores the same section pasted twice and unrelated lines', () => {
    const { classes, skipped } = parseWorksheet(`Registration Worksheet\n${WORKSHEET}\n${WORKSHEET}\nTotal credits 2.5`)
    expect(classes).toHaveLength(4)
    expect(skipped).toHaveLength(1)
  })
})

describe('kindForSection', () => {
  it.each([['A', 'lecture'], ['B', 'lecture'], ['L8', 'lab'], ['L2E', 'lab'], ['CT', 'tutorial'], ['BT', 'tutorial'], ['B1', 'lab']])(
    '%s → %s', (section, kind) => expect(kindForSection(section)).toBe(kind),
  )
})

describe('toMeetings', () => {
  it('makes one meeting per day and skips ones already in the schedule', () => {
    const { classes } = parseWorksheet(WORKSHEET)
    const existing = [{ course: 'ELEC2501', weekday: 1, startTime: '13:05', endTime: '14:25' }]
    const rows = toMeetings(classes, existing)
    expect(rows).toHaveLength(4) // ELEC lecture Wed, ELEC lab, MATH tutorial, SYSC lab
    expect(rows[0]).toEqual({ course: 'ELEC 2501', kind: 'lecture', weekday: 3, startTime: '13:05', endTime: '14:25', location: '', weekAnchor: null })
  })
})

describe('detectBiweekly', () => {
  const worksheet = `
    Already Registered  34470  SYSC 2310 B    Intro to Digital Systems  Mon Wed 08:35 to 09:55  0.50
    Already Registered  34473  SYSC 2310 L2E  Intro to Digital Systems  Tue 08:35 to 11:25  0.00
    Already Registered  31565  ELEC 2501 L8   Circuits and Signals      Fri 08:35 to 11:25  0.00`
  const timetable = `
Week Starting: September 13, 2026
Sunday    Monday    Tuesday    Wednesday    Thursday    Friday    Saturday
09:00
     SYSC 2310 B         SYSC 2310 B         ELEC 2501 L8
Week Starting: September 20, 2026
Sunday    Monday    Tuesday    Wednesday    Thursday    Friday    Saturday
09:00
     SYSC 2310 B    SYSC 2310 L2E    SYSC 2310 B         ELEC 2501 L8
`

  it('finds the section missing from some weeks and dates it in a week it meets', () => {
    const { classes } = parseWorksheet(worksheet + timetable)
    expect(detectBiweekly(worksheet + timetable, classes)).toEqual({ 34473: '2026-09-22' })
  })

  it('needs at least two weeks with classes', () => {
    const oneWeek = timetable.split('Week Starting: September 20')[0] + 'Week Starting: September 20, 2026\n(nothing)'
    const { classes } = parseWorksheet(worksheet)
    expect(detectBiweekly(oneWeek, classes)).toEqual({})
  })

  it('does not confuse section B with B1', () => {
    const { classes } = parseWorksheet(`Registered 34457 SYSC 1006 B Fndn Mon Wed 16:35 to 17:55 0.50
Registered 34458 SYSC 1006 B1 Fndn Tue 14:35 to 16:25 0.00`)
    const text = `Week Starting: September 13, 2026\nSYSC 1006 B1\nWeek Starting: September 20, 2026\nSYSC 1006 B1  SYSC 1006 B`
    expect(detectBiweekly(text, classes)).toEqual({ 34457: '2026-09-21' })
  })
})
