import { describe, it, expect } from 'vitest'
import {
  formatWeek, learningStatus, shiftWeeks, timeLeft, validateLearningItem, weekDeadline, weekStartOf,
} from '../learningList'

const item = (o = {}) => ({ id: 'i1', weekStart: '2026-11-09', text: 'Thevenin', kind: 'learn', course: '', done: false, createdAt: '2026-11-10T10:00:00Z', ...o })

describe('weeks', () => {
  it('starts weeks on Monday', () => {
    expect(weekStartOf(new Date(2026, 10, 9, 8))).toBe('2026-11-09')   // Mon
    expect(weekStartOf(new Date(2026, 10, 12, 13))).toBe('2026-11-09') // Thu
    expect(weekStartOf(new Date(2026, 10, 15, 23, 59))).toBe('2026-11-09') // Sun night
    expect(weekStartOf(new Date(2026, 10, 16, 0, 0))).toBe('2026-11-16')
    expect(weekStartOf(new Date(2027, 0, 1))).toBe('2026-12-28') // across a year
  })

  it('is due Sunday 11:59 PM', () => {
    const d = weekDeadline('2026-11-09')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 10, 15, 23, 59])
  })

  it('formats and shifts weeks', () => {
    expect(formatWeek('2026-11-09')).toBe('Nov 9 – Nov 15')
    expect(shiftWeeks('2026-11-09', -8)).toBe('2026-09-14')
  })

  it('counts days left', () => {
    expect(timeLeft(new Date(2026, 10, 12, 9))).toBe('3 days left')   // Thu
    expect(timeLeft(new Date(2026, 10, 14, 9))).toBe('1 day left')    // Sat
    expect(timeLeft(new Date(2026, 10, 15, 9))).toBe('Due tonight')   // Sun
  })
})

describe('learningStatus', () => {
  const now = new Date(2026, 10, 12, 12)

  it('lists this week unfinished first and flags past unfinished items', () => {
    const s = learningStatus([
      item({ id: 'a', done: true }),
      item({ id: 'b' }),
      item({ id: 'old', weekStart: '2026-11-02' }),
      item({ id: 'oldDone', weekStart: '2026-11-02', done: true }),
    ], now)
    expect(s.thisWeek.map(i => i.id)).toEqual(['b', 'a'])
    expect(s.doneCount).toBe(1)
    expect(s.overdue.map(i => i.id)).toEqual(['old'])
    expect(s.wouldBlock).toBe(true)
  })

  it('does not block when past weeks are finished', () => {
    expect(learningStatus([item(), item({ id: 'x', weekStart: '2026-11-02', done: true })], now).wouldBlock).toBe(false)
  })

  it('this week only becomes overdue after Sunday 11:59 PM', () => {
    const items = [item()]
    expect(learningStatus(items, new Date(2026, 10, 15, 23, 59)).wouldBlock).toBe(false)
    expect(learningStatus(items, new Date(2026, 10, 16, 0, 0)).wouldBlock).toBe(true)
  })
})

describe('validateLearningItem', () => {
  it('needs text under 300 characters', () => {
    expect(validateLearningItem({ text: '  ' }).text).toBeTruthy()
    expect(validateLearningItem({ text: 'x'.repeat(301) }).text).toBeTruthy()
    expect(validateLearningItem({ text: 'Fourier series' })).toEqual({})
  })
})
