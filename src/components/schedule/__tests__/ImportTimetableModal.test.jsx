import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ImportTimetableModal from '../ImportTimetableModal'

const WORKSHEET = `
     Already Registered    31255    COOP 1000 A    Co-op    Unscheduled    0.00
     Already Registered    31556    ELEC 2501 B    Circuits and Signals    Mon Wed 13:05 to 14:25    0.50
     Already Registered    34470    SYSC 2310 B    Intro to Digital Systems    Mon Wed 08:35 to 09:55    0.50
     Already Registered    34473    SYSC 2310 L2E    Intro to Digital Systems    Tue 08:35 to 11:25    0.00
`
const TIMETABLE = `
Week Starting: September 13, 2026
     SYSC 2310 B         SYSC 2310 B
     ELEC 2501 B         ELEC 2501 B
Week Starting: September 20, 2026
     SYSC 2310 B    SYSC 2310 L2E    SYSC 2310 B
     ELEC 2501 B         ELEC 2501 B
`

function setup(existing = []) {
  const onImport = vi.fn().mockResolvedValue(true)
  const onClose = vi.fn()
  render(<ImportTimetableModal existing={existing} onImport={onImport} onClose={onClose} />)
  const paste = text => fireEvent.change(screen.getByLabelText('Registration worksheet'), { target: { value: text } })
  return { onImport, onClose, paste }
}

describe('ImportTimetableModal', () => {
  it('previews the worksheet and adds one meeting per day', async () => {
    const { onImport, onClose, paste } = setup()
    paste(WORKSHEET)
    expect(screen.getByText(/Skipped \(no class times\): COOP 1000 A/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add 5 classes' }))
    await waitFor(() => expect(onImport).toHaveBeenCalled())
    const meetings = onImport.mock.calls[0][0]
    expect(meetings).toHaveLength(5)
    expect(meetings.find(m => m.course === 'SYSC 2310' && m.weekday === 2)).toMatchObject({ kind: 'lab', weekAnchor: null })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('marks the biweekly lab found in the pasted timetable', async () => {
    const { onImport, paste } = setup()
    paste(WORKSHEET + TIMETABLE)
    expect(screen.getByText(/only some weeks have it/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add 5 classes' }))
    await waitFor(() => expect(onImport).toHaveBeenCalled())
    const lab = onImport.mock.calls[0][0].find(m => m.weekday === 2)
    expect(lab.weekAnchor).toBe('2026-09-22')
  })

  it('lets a class be left out and skips ones already in the schedule', async () => {
    const existing = [{ course: 'ELEC 2501', weekday: 1, startTime: '13:05', endTime: '14:25' }]
    const { onImport, paste } = setup(existing)
    paste(WORKSHEET)
    fireEvent.click(screen.getByLabelText('Include SYSC 2310 L2E'))
    expect(screen.getByText(/1 already in your schedule/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add 3 classes' }))
    await waitFor(() => expect(onImport).toHaveBeenCalled())
    expect(onImport.mock.calls[0][0]).toHaveLength(3)
  })

  it('needs a date when every other week is ticked by hand', () => {
    const { onImport, paste } = setup()
    paste(WORKSHEET)
    fireEvent.click(screen.getAllByLabelText('Every other week')[0])
    expect(screen.getByText('Pick a date for each every-other-week class.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Add/ }))
    expect(onImport).not.toHaveBeenCalled()
  })
})
