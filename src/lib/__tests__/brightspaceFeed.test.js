import { describe, it, expect } from 'vitest'
import {
  courseCode,
  isBrightspaceFeedUrl,
  parseIcs,
  planSync,
  selectDueItems,
  termStart,
} from '../../../supabase/functions/_shared/brightspaceFeed.js'
import { normalizeFeedUrl } from '../brightspaceRepo.js'

// 2026-10-14 16:00 UTC = 12:00 in Toronto (EDT, UTC-4)
const NOW = new Date('2026-10-14T16:00:00Z')
const TZ  = 'America/Toronto'

const SYSC2310 = 'Merged SYSC2310 A:B Intro to Digital Systems (LEC) Fall 2026 [34469:34470]'
const SYSC1006 = 'Merged SYSC1006 A:B Fndn Imperative Programming (LEC) Fall 2026 [34453:34457]'
const CHEM     = 'Merged CHEM1101 L1-6 Chemistry for Engineers (LAB) Fall 2026 [30859:30860]'

function vevent({ uid, summary, location = SYSC2310, start, description = '' }) {
  return [
    'BEGIN:VEVENT',
    `SUMMARY:${summary}`,
    `LOCATION:${location}`,
    `DESCRIPTION:${description}`,
    `DTSTART${start.startsWith(';') ? start : `:${start}`}`,
    `UID:${uid}@brightspace.example`,
    'END:VEVENT',
  ].join('\r\n')
}

function feed(...events) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n')
}

function items(text, now = NOW) {
  return selectDueItems(parseIcs(text, { timeZone: TZ }), { now, timeZone: TZ })
}

describe('parseIcs', () => {
  it('unfolds continuation lines and unescapes text', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:Lab 1\\, part A - Due',
      'LOCATION:Merged SYSC2310 A:B Intro to Digital Sy',
      '\tstems (LEC)',
      'DTSTART:20261021T153000Z',
      'UID:1@x',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const [e] = parseIcs(text)
    expect(e.summary).toBe('Lab 1, part A - Due')
    expect(e.location).toBe('Merged SYSC2310 A:B Intro to Digital Systems (LEC)')
    expect(e.start.at.toISOString()).toBe('2026-10-21T15:30:00.000Z')
  })

  it('reads all-day and TZID start values', () => {
    const [allDay, zoned] = parseIcs(feed(
      vevent({ uid: 'a', summary: 'X - Due', start: ';VALUE=DATE:20261030' }),
      vevent({ uid: 'b', summary: 'Y - Due', start: ';TZID=America/Toronto:20261030T235900' }),
    ))
    expect(allDay.start).toEqual({ date: '2026-10-30' })
    expect(zoned.start.at.toISOString()).toBe('2026-10-31T03:59:00.000Z')
  })
})

describe('selectDueItems', () => {
  it('keeps only "- Due" events, dropping Available/Ends/plain events', () => {
    const result = items(feed(
      vevent({ uid: '1', summary: 'Lab3 report submission - Due', start: '20261021T153000Z' }),
      vevent({ uid: '2', summary: 'Lab3 report submission - Available', start: '20261001T153000Z' }),
      vevent({ uid: '3', summary: 'Lab3 report submission - Availability Ends', start: '20261022T153000Z' }),
      vevent({ uid: '5', summary: 'Co-op info session', start: '20261020T153000Z' }),
    ))
    expect(result.map(i => i.uid)).toEqual(['1@brightspace.example'])
  })

  it("keeps a quiz/folder's only Special Access due date (ELEC 2501 lab reports)", () => {
    const [item] = items(feed(vevent({
      uid: '1',
      summary: 'Submission Folder Special Access: Lab 2 Report Submission - Due',
      location: 'ELEC2501B Circuits and Signals (LEC) Fall 2026',
      start: '20261013T035900Z',
      description: 'View event - https://brightspace.example/d2l/lms/dropbox/user/folder_submit_files.d2l?ou=1&db=310358',
    })))
    expect(item).toMatchObject({ title: 'Lab 2 Report Submission', course: 'ELEC 2501', dueDate: '2026-10-12' })
  })

  it('skips Special Access dates when a quiz has several (per-section CHEM labs)', () => {
    const link = 'View event - https://brightspace.example/d2l/lms/quizzing/quizzing.d2l?ou=1&qi=193991'
    const result = items(feed(
      vevent({ uid: '1', summary: 'Quiz Special Access: Fe: Pre-Lab Quiz - Due', location: CHEM, start: '20261023T123000Z', description: link }),
      vevent({ uid: '2', summary: 'Quiz Special Access: Fe: Pre-Lab Quiz - Due', location: CHEM, start: '20261024T123000Z', description: link }),
      vevent({ uid: '3', summary: 'Quiz Special Access: Fe: Pre-Lab Quiz - Due', location: CHEM, start: '20261023T123000Z', description: link }),
    ))
    expect(result).toEqual([])
  })

  it('prefers the plain due date over a Special Access one for the same quiz', () => {
    const link = 'View event - https://brightspace.example/d2l/lms/quizzing/quizzing.d2l?ou=1&qi=5'
    const result = items(feed(
      vevent({ uid: '1', summary: 'Quiz 1 - Due', start: '20261021T035900Z', description: link }),
      vevent({ uid: '2', summary: 'Quiz Special Access: Quiz 1 - Due', start: '20261028T035900Z', description: link }),
    ))
    expect(result.map(i => i.uid)).toEqual(['1@brightspace.example'])
  })

  it('names non-course items by their org unit', () => {
    const [item] = items(feed(vevent({
      uid: '1',
      summary: 'Quiz Special Access: Laboratory Safety Quiz (2026) - Due',
      location: 'EHS: Laboratory Safety Training',
      start: '20261031T020000Z',
    })))
    expect(item).toMatchObject({ title: 'Laboratory Safety Quiz (2026)', course: 'EHS: Laboratory Safety Training', dueDate: '2026-10-30' })
  })

  it('maps title, course, local due date and time', () => {
    const [item] = items(feed(vevent({
      uid: '1',
      summary: 'Assignment 1 - Due',
      location: SYSC1006,
      start: '20261018T003000Z', // Sat Oct 17, 8:30 PM in Toronto
      description: 'Due soon\\n\\nView event - https://brightspace.example/d2l/le/calendar/1/event/2/detailsview',
    })))
    expect(item).toMatchObject({
      title: 'Assignment 1',
      course: 'SYSC 1006',
      dueDate: '2026-10-17',
      dueTime: '20:30',
      dueAt: '2026-10-18T00:30:00.000Z',
      past: false,
    })
    expect(item.description).toBe(
      'Imported from Brightspace · due 8:30 PM\nhttps://brightspace.example/d2l/le/calendar/1/event/2/detailsview',
    )
  })

  it('handles the daylight-saving change (11:59 PM is 03:59Z before Nov 1, 04:59Z after)', () => {
    const [before, after] = items(feed(
      vevent({ uid: '1', summary: 'A - Due', start: '20261024T035900Z' }),
      vevent({ uid: '2', summary: 'B - Due', start: '20261117T045900Z' }),
    ))
    expect([before.dueDate, before.dueTime]).toEqual(['2026-10-23', '23:59'])
    expect([after.dueDate, after.dueTime]).toEqual(['2026-11-16', '23:59'])
  })

  it('marks past deadlines and skips earlier terms', () => {
    const result = items(feed(
      vevent({ uid: 'old',  summary: 'Old - Due',  start: '20260410T035900Z' }),
      vevent({ uid: 'past', summary: 'Past - Due', start: '20261013T035900Z' }),
      vevent({ uid: 'next', summary: 'Next - Due', start: '20261021T035900Z' }),
    ))
    expect(result.map(i => [i.title, i.past])).toEqual([['Past', true], ['Next', false]])
  })

  it('merges upload companions into the assignment due the same day', () => {
    const result = items(feed(
      vevent({ uid: '1', summary: 'Assignment 3:Place to upload your solution - Due', start: '20261024T035900Z' }),
      vevent({ uid: '2', summary: 'Assignment 3:Gate-level implementation - Due',   start: '20261024T035959Z' }),
      vevent({ uid: '3', summary: 'Lab 12 - Due', location: SYSC1006, start: '20261211T211500Z' }),
      vevent({ uid: '4', summary: 'Lab 13 - Due', location: SYSC1006, start: '20261211T211500Z' }),
    ))
    expect(result.map(i => i.title)).toEqual(['Assignment 3:Gate-level implementation', 'Lab 12', 'Lab 13'])
  })

  it('keeps an upload-titled item when it is the only one that day', () => {
    const result = items(feed(
      vevent({ uid: '1', summary: 'Assignment 4: Place your solution here - Due', start: '20261117T045900Z' }),
    ))
    expect(result).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('courseCode', () => {
    expect(courseCode(SYSC2310)).toBe('SYSC 2310')
    expect(courseCode('COOP1000A Co op (OTH) Fall 2026')).toBe('COOP 1000')
    expect(courseCode('TA Pedagogical Training Hub')).toBe('')
  })

  it('termStart', () => {
    expect(termStart(NOW, TZ)).toBe('2026-09-01')
    expect(termStart(new Date('2027-02-01T12:00:00Z'), TZ)).toBe('2027-01-01')
    expect(termStart(new Date('2027-06-01T12:00:00Z'), TZ)).toBe('2027-05-01')
  })

  it('feed URL checks', () => {
    const https = 'https://brightspace.carleton.ca/d2l/le/calendar/feed/user/feed.ics?token=abc'
    expect(isBrightspaceFeedUrl(https)).toBe(true)
    expect(isBrightspaceFeedUrl('http://brightspace.carleton.ca/d2l/le/calendar/feed/user/feed.ics')).toBe(false)
    expect(isBrightspaceFeedUrl('https://example.com/calendar.ics')).toBe(false)
    expect(normalizeFeedUrl(`  webcal://brightspace.carleton.ca/d2l/le/calendar/feed/user/feed.ics?token=abc `)).toBe(https)
    expect(normalizeFeedUrl('not a url')).toBeNull()
  })
})

describe('planSync', () => {
  const item = (uid, extra = {}) => ({ uid, title: `T${uid}`, dueDate: '2026-10-20', dueTime: '23:59', ...extra })
  const link = (extra = {}) => ({ assignment_id: 'A', synced_title: 'Ta', synced_due_date: '2026-10-20', synced_due_time: '23:59:00', ...extra })

  it('inserts new items, leaves unchanged ones alone', () => {
    const links = new Map([['a', link()]])
    const plan = planSync([item('a'), item('b')], links)
    expect(plan.inserts.map(i => i.uid)).toEqual(['b'])
    expect(plan.updates).toEqual([])
    expect(plan.unchanged).toBe(1)
  })

  it('updates only the fields Brightspace changed', () => {
    const links = new Map([['a', link({ synced_due_date: '2026-10-18' })]])
    const plan = planSync([item('a')], links)
    expect(plan.updates).toEqual([{ item: item('a'), assignmentId: 'A', patch: { due_date: '2026-10-20' } }])
  })

  it('fills in the due time of items imported before due times existed', () => {
    const links = new Map([['a', link({ synced_due_time: null })]])
    expect(planSync([item('a')], links).updates[0].patch).toEqual({ due_time: '23:59' })
  })

  it('updates the time when Brightspace moves it', () => {
    const links = new Map([['a', link({ synced_due_time: '17:00:00' })]])
    expect(planSync([item('a')], links).updates[0].patch).toEqual({ due_time: '23:59' })
  })

  it('does not re-create an assignment the user deleted', () => {
    const links = new Map([['a', link({ assignment_id: null })]])
    const plan = planSync([item('a', { dueDate: '2026-10-25' })], links)
    expect(plan.inserts).toEqual([])
    expect(plan.updates).toEqual([])
  })
})
