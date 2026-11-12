import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import DayTimelineModal from '../DayTimelineModal'
import CalendarView from '../CalendarView'

// Tue Nov 3, 2026, 9:00 AM
const NOW = new Date(2026, 10, 3, 9, 0)

const meetings = [
  { id: 'lec', course: 'MATH 1005', kind: 'lecture', weekday: 2, startTime: '13:05', endTime: '14:25', location: '' },
  { id: 'lab', course: 'SYSC 2310', kind: 'lab', weekday: 2, startTime: '08:35', endTime: '11:25', location: '', weekAnchor: '2026-09-22' },
  { id: 'wed', course: 'ELEC 2501', kind: 'lecture', weekday: 3, startTime: '13:05', endTime: '14:25', location: '' },
]

const assignments = [
  { id: 'a', title: 'Essay draft', course: 'ENGL 1000', dueDate: '2026-11-03', priority: 'low', status: 'pending' },
  { id: 'b', title: 'ELEC Lab 4', course: 'ELEC 2501', dueDate: '2026-11-03', dueTime: '23:59', priority: 'high', status: 'pending' },
  { id: 'c', title: 'Quiz 3', course: 'MATH 1005', dueDate: '2026-11-03', dueTime: '08:00', priority: 'medium', status: 'pending' },
  { id: 'd', title: 'Other day', course: 'X', dueDate: '2026-11-04', priority: 'low', status: 'pending' },
]

function renderModal(props = {}) {
  const onChangeDate = vi.fn()
  const onClose = vi.fn()
  render(
    <DayTimelineModal
      dateKey="2026-11-03" assignments={assignments} meetings={meetings}
      onChangeDate={onChangeDate} onClose={onClose} now={NOW} {...props}
    />,
  )
  return { onChangeDate, onClose }
}

const texts = selector => [...document.querySelectorAll(selector)].map(el => el.textContent)

describe('DayTimelineModal', () => {
  it("lists the day's classes in time order, with the current one marked", () => {
    renderModal()
    expect(texts('.day-class-name')).toEqual(['SYSC 2310 · LabNow', 'MATH 1005 · Lecture'])
    expect(screen.getByText('every other week')).toBeTruthy()
  })

  it('lists what is due by time, untimed last, overdue flagged', () => {
    renderModal()
    expect(texts('.day-due-title')).toEqual(['Quiz 3', 'ELEC Lab 4', 'Essay draft'])
    expect(texts('.day-due-time')).toEqual(['8:00 AM', '11:59 PM', 'End of day'])
    expect(document.querySelector('.day-due-time.is-late').textContent).toBe('8:00 AM')
  })

  it('hides a biweekly class in its off week', () => {
    renderModal({ dateKey: '2026-11-10', now: new Date(2026, 10, 10, 9, 0) })
    expect(texts('.day-class-name')).toEqual(['MATH 1005 · Lecture'])
  })

  it('steps days with the arrows and keys, closes with Esc', () => {
    const { onChangeDate, onClose } = renderModal()
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(onChangeDate).toHaveBeenLastCalledWith('2026-11-04')
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(onChangeDate).toHaveBeenLastCalledWith('2026-11-02')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('DayTimelineModal placement', () => {
  it('renders over the whole page and closes on a click outside the box only', () => {
    const { onClose } = renderModal()
    const backdrop = document.querySelector('.day-modal-backdrop')
    expect(backdrop.parentElement).toBe(document.body)
    fireEvent.mouseDown(document.querySelector('.day-modal'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(backdrop)
    expect(onClose).toHaveBeenCalled()
  })
})

describe('CalendarView double-click', () => {
  it('opens the day view and keeps the day selected', () => {
    render(<CalendarView assignments={assignments} classMeetings={meetings} />)
    const cell = document.querySelector('.cal-day--today') ?? document.querySelector('.cal-day')
    fireEvent.doubleClick(cell)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(cell.className).toContain('cal-day--selected')
  })
})
