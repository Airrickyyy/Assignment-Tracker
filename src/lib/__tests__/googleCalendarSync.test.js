import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  GOOGLE_COLOR_BY_SLOT,
  KEEP_PAST_DAYS,
  addDays,
  buildEvent,
  eventIdFor,
  isJarvisEventId,
  planCalendarSync,
} from '../../../supabase/functions/_shared/googleCalendarSync.js'
import { COURSE_PALETTE } from '../courseColors'

const invoke = vi.fn()
const maybeSingle = vi.fn()
vi.mock('../supabaseClient', () => ({
  supabase: {
    functions: { invoke: (...args) => invoke(...args) },
    from: () => ({ select: () => ({ maybeSingle: () => maybeSingle() }) }),
  },
}))

const {
  SYNC_DELAY_MS,
  requestGoogleCalendarSync,
  resetGoogleCalendarSyncState,
} = await import('../googleCalendarRepo.js')

const ID = '3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b'
const TODAY = '2026-10-29'

function assignment(overrides = {}) {
  return {
    id: ID,
    title: 'Lab 4',
    course: 'ELEC 2501',
    due_date: '2026-10-31',
    status: 'pending',
    priority: 'low',
    description: null,
    ...overrides,
  }
}

describe('event ids', () => {
  it('derives a valid Google (base32hex) id from the assignment id', () => {
    const id = eventIdFor(ID)
    expect(id).toBe('jv3f2a9c1e5b7d4e8f9a0b1c2d3e4f5a6b')
    expect(id).toMatch(/^[0-9a-v]{5,1024}$/)
    expect(isJarvisEventId(id)).toBe(true)
  })

  it('does not claim events JARVIS did not create', () => {
    expect(isJarvisEventId('abc123')).toBe(false)
    expect(isJarvisEventId('jvnothex')).toBe(false)
    expect(isJarvisEventId(undefined)).toBe(false)
  })
})

describe('buildEvent', () => {
  it('makes an all-day event on the due date with no reminders', () => {
    const e = buildEvent(assignment(), {})
    expect(e.summary).toBe('ELEC 2501 · Lab 4')
    expect(e.start).toEqual({ date: '2026-10-31' })
    expect(e.end).toEqual({ date: '2026-11-01' })
    expect(e.transparency).toBe('transparent')
    expect(e.reminders).toEqual({ useDefault: false, overrides: [] })
    expect(e.colorId).toBeUndefined()
  })

  it('marks completed assignments and keeps the description', () => {
    const e = buildEvent(assignment({ status: 'completed', description: 'Upload to Brightspace' }), {})
    expect(e.summary).toBe('✓ ELEC 2501 · Lab 4')
    expect(e.description.startsWith('Upload to Brightspace\n\n')).toBe(true)
  })

  it('marks high and medium priority, but not low or completed', () => {
    expect(buildEvent(assignment({ priority: 'high' }), {}).summary).toBe('🔴 ELEC 2501 · Lab 4')
    expect(buildEvent(assignment({ priority: 'medium' }), {}).summary).toBe('🟡 ELEC 2501 · Lab 4')
    expect(buildEvent(assignment({ priority: 'low' }), {}).summary).toBe('ELEC 2501 · Lab 4')
    expect(buildEvent(assignment({ priority: 'high', status: 'completed' }), {}).summary).toBe('✓ ELEC 2501 · Lab 4')
  })

  it('updates the event when the priority changes', () => {
    const existing = buildEvent(assignment(), {})
    const plan = planCalendarSync([assignment({ priority: 'high' })], [existing], { courseColors: {}, today: TODAY })
    expect(plan.updates[0].summary).toBe('🔴 ELEC 2501 · Lab 4')
  })

  it('puts the due time first in the description', () => {
    const e = buildEvent(assignment({ due_time: '17:00:00', description: 'Upload to Brightspace' }), {})
    expect(e.description.startsWith('Due 5:00 PM\nUpload to Brightspace\n\n')).toBe(true)
    expect(e.start).toEqual({ date: '2026-10-31' })
  })

  it('uses the title alone when there is no course', () => {
    expect(buildEvent(assignment({ course: '' }), {}).summary).toBe('Lab 4')
  })

  it('maps the course color, matching course names loosely', () => {
    expect(buildEvent(assignment(), { ELEC2501: 7 }).colorId).toBe('11')
  })
})

describe('course color mapping', () => {
  it('has one distinct Google color per palette slot', () => {
    expect(GOOGLE_COLOR_BY_SLOT).toHaveLength(COURSE_PALETTE.length)
    expect(new Set(GOOGLE_COLOR_BY_SLOT).size).toBe(GOOGLE_COLOR_BY_SLOT.length)
    for (const id of GOOGLE_COLOR_BY_SLOT) expect(Number(id)).toBeGreaterThanOrEqual(1)
  })
})

describe('addDays', () => {
  it('crosses month and year ends', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('planCalendarSync', () => {
  const opts = { courseColors: {}, today: TODAY }

  it('inserts events that are missing', () => {
    const plan = planCalendarSync([assignment()], [], opts)
    expect(plan.inserts.map(e => e.id)).toEqual([eventIdFor(ID)])
    expect(plan.updates).toEqual([])
    expect(plan.deletes).toEqual([])
  })

  it('leaves matching events alone', () => {
    const existing = buildEvent(assignment(), {})
    const plan = planCalendarSync([assignment()], [existing], opts)
    expect(plan).toMatchObject({ inserts: [], updates: [], deletes: [], unchanged: 1 })
  })

  it('updates events whose assignment changed', () => {
    const existing = buildEvent(assignment(), {})
    const plan = planCalendarSync([assignment({ due_date: '2026-11-02' })], [existing], opts)
    expect(plan.updates).toHaveLength(1)
    expect(plan.updates[0].start.date).toBe('2026-11-02')
  })

  it('updates the color when a course color is chosen', () => {
    const existing = buildEvent(assignment(), {})
    const plan = planCalendarSync([assignment()], [existing], { ...opts, courseColors: { ELEC2501: 0 } })
    expect(plan.updates[0].colorId).toBe('7')
  })

  it('deletes events of deleted assignments but never foreign events', () => {
    const stale = buildEvent(assignment({ id: '00000000-0000-4000-8000-000000000001' }), {})
    const foreign = { id: 'userevent1', summary: 'Dentist', start: { date: TODAY }, end: { date: TODAY } }
    const plan = planCalendarSync([], [stale, foreign], opts)
    expect(plan.deletes).toEqual([stale.id])
  })

  it(`skips assignments due more than ${KEEP_PAST_DAYS} days ago and removes their events`, () => {
    const old = assignment({ due_date: addDays(TODAY, -KEEP_PAST_DAYS - 1) })
    const plan = planCalendarSync([old], [buildEvent(old, {})], opts)
    expect(plan.inserts).toEqual([])
    expect(plan.deletes).toEqual([eventIdFor(ID)])
  })
})

describe('requestGoogleCalendarSync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    invoke.mockReset().mockResolvedValue({ data: { ok: true }, error: null })
    maybeSingle.mockReset()
    resetGoogleCalendarSyncState()
  })
  afterEach(() => vi.useRealTimers())

  it('batches quick edits into one sync when connected', async () => {
    maybeSingle.mockResolvedValue({ data: { connected_at: '2026-10-29T12:00:00Z' }, error: null })
    requestGoogleCalendarSync()
    requestGoogleCalendarSync()
    requestGoogleCalendarSync()
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS)
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('google-calendar', { body: { action: 'sync' } })
  })

  it('does nothing when Google Calendar is not connected', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    requestGoogleCalendarSync()
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS)
    requestGoogleCalendarSync()
    await vi.advanceTimersByTimeAsync(SYNC_DELAY_MS)
    expect(invoke).not.toHaveBeenCalled()
    expect(maybeSingle).toHaveBeenCalledTimes(1)
  })
})
