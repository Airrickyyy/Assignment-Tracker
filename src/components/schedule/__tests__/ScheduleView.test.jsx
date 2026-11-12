import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ScheduleView from '../ScheduleView'

const TUESDAY = new Date(2026, 10, 3, 9, 0)

function renderView(props = {}) {
  const handlers = {
    onAdd: vi.fn().mockResolvedValue(true),
    onUpdate: vi.fn().mockResolvedValue(true),
    onDelete: vi.fn().mockResolvedValue(true),
  }
  render(<ScheduleView meetings={[]} courses={['SYSC 2310']} now={TUESDAY} {...handlers} {...props} />)
  return handlers
}

describe('ScheduleView', () => {
  it('shows an empty state without classes', () => {
    renderView()
    expect(screen.getByText('No classes yet.')).toBeTruthy()
  })

  it('adds one class on several days', async () => {
    const { onAdd } = renderView()
    fireEvent.click(screen.getByRole('button', { name: '+ Add Class' }))
    fireEvent.change(screen.getByLabelText(/Course/), { target: { value: ' SYSC 2310 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thursday' }))
    fireEvent.change(screen.getByLabelText(/Starts/), { target: { value: '10:05' } })
    fireEvent.change(screen.getByLabelText(/Ends/), { target: { value: '11:25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }))
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith({
      course: 'SYSC 2310', kind: 'lecture', weekdays: [2, 4], startTime: '10:05', endTime: '11:25', location: '', weekAnchor: null, startsOn: null, endsOn: null,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('does not save an incomplete class', () => {
    const { onAdd } = renderView()
    fireEvent.click(screen.getByRole('button', { name: '+ Add Class' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }))
    expect(onAdd).not.toHaveBeenCalled()
    expect(screen.getByText('Pick at least one day.')).toBeTruthy()
  })

  it('edits and deletes a meeting from the week grid', async () => {
    const meeting = { id: 'm1', course: 'SYSC 2310', kind: 'lab', weekday: 2, startTime: '14:35', endTime: '17:25', location: '' }
    const { onDelete } = renderView({ meetings: [meeting] })
    expect(screen.getByText('Today')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /SYSC 2310/ }))
    expect(screen.getByLabelText(/Course/).value).toBe('SYSC 2310')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalled())
  })

  it('applies term dates to every class', async () => {
    const onSetTerm = vi.fn().mockResolvedValue(true)
    const meeting = { id: 'm1', course: 'SYSC 2310', kind: 'lab', weekday: 2, startTime: '14:35', endTime: '17:25', location: '' }
    renderView({ meetings: [meeting], onSetTerm, onChangeBreaks: vi.fn() })
    fireEvent.change(screen.getByLabelText('Term first day'), { target: { value: '2026-09-08' } })
    fireEvent.change(screen.getByLabelText('Term last day'), { target: { value: '2026-12-08' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to all classes' }))
    await waitFor(() => expect(onSetTerm).toHaveBeenCalledWith('2026-09-08', '2026-12-08'))
    expect(await screen.findByText('Saved for every class.')).toBeTruthy()
  })

  it('dims a class whose term has ended', () => {
    const meeting = { id: 'm1', course: 'SYSC 2310', kind: 'lab', weekday: 2, startTime: '14:35', endTime: '17:25', location: '', endsOn: '2026-10-01' }
    renderView({ meetings: [meeting] })
    expect(screen.getByText(/ended Oct 1/)).toBeTruthy()
  })

  it('adds and removes a day off', () => {
    const onChangeBreaks = vi.fn()
    renderView({ onChangeBreaks, onSetTerm: vi.fn() })
    fireEvent.change(screen.getByLabelText('Day off name'), { target: { value: ' Reading week ' } })
    fireEvent.change(screen.getByLabelText('Day off from'), { target: { value: '2026-10-26' } })
    fireEvent.change(screen.getByLabelText('Day off to'), { target: { value: '2026-10-30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add day off' }))
    expect(onChangeBreaks).toHaveBeenCalledWith([{ label: 'Reading week', start: '2026-10-26', end: '2026-10-30' }])
  })

  it('lists days off and marks today', () => {
    const onChangeBreaks = vi.fn()
    const breaks = [{ label: 'Fall break', start: '2026-11-02', end: '2026-11-06' }, { label: '', start: '2026-12-25', end: '2026-12-25' }]
    renderView({ onChangeBreaks, onSetTerm: vi.fn(), breaks })
    expect(screen.getByText('No classes today · Fall break')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove day off Dec 25' }))
    expect(onChangeBreaks).toHaveBeenCalledWith([breaks[0]])
  })

  it('rejects a day off that ends before it starts', () => {
    const onChangeBreaks = vi.fn()
    renderView({ onChangeBreaks, onSetTerm: vi.fn() })
    fireEvent.change(screen.getByLabelText('Day off from'), { target: { value: '2026-10-30' } })
    fireEvent.change(screen.getByLabelText('Day off to'), { target: { value: '2026-10-26' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add day off' }))
    expect(onChangeBreaks).not.toHaveBeenCalled()
    expect(screen.getByText('Must be on or after the first day.')).toBeTruthy()
  })
})
