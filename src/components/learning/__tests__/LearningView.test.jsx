import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import LearningView from '../LearningView'

const THURSDAY = new Date(2026, 10, 12, 12)
const item = (o = {}) => ({ id: 'i1', weekStart: '2026-11-09', text: 'Thevenin equivalents', kind: 'confused', course: 'ELEC 2501', done: false, createdAt: '2026-11-10T10:00:00Z', ...o })

function renderView(props = {}) {
  const handlers = {
    onAdd: vi.fn().mockResolvedValue(true),
    onToggle: vi.fn().mockResolvedValue(true),
    onDelete: vi.fn().mockResolvedValue(true),
  }
  render(<LearningView items={[]} courses={['ELEC 2501']} now={THURSDAY} {...handlers} {...props} />)
  return handlers
}

describe('LearningView', () => {
  it('shows the week, deadline and an empty state', () => {
    renderView()
    expect(screen.getByText('This week · Nov 9 – Nov 15')).toBeTruthy()
    expect(screen.getByText('Due Sunday 11:59 PM · 3 days left')).toBeTruthy()
    expect(screen.getByText(/Nothing on this week's list yet/)).toBeTruthy()
  })

  it('adds an item to this week', async () => {
    const { onAdd } = renderView()
    fireEvent.change(screen.getByLabelText('What to learn'), { target: { value: ' Fourier series ' } })
    fireEvent.click(screen.getByRole('button', { name: "Didn't get it in class" }))
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'ELEC 2501' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith({
      text: 'Fourier series', kind: 'confused', course: 'ELEC 2501', weekStart: '2026-11-09',
    }))
    await waitFor(() => expect(screen.getByLabelText('What to learn').value).toBe(''))
  })

  it('does not add an empty item', () => {
    const { onAdd } = renderView()
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onAdd).not.toHaveBeenCalled()
    expect(screen.getByText('Write what you need to learn.')).toBeTruthy()
  })

  it('checks off and deletes this week\'s items, with progress', async () => {
    const { onToggle, onDelete } = renderView({ items: [item(), item({ id: 'i2', text: 'Phasors', done: true })] })
    expect(screen.getByText('1 / 2 done')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Mark done: Thevenin equivalents'))
    await waitFor(() => expect(onToggle).toHaveBeenCalledWith('i1', true))
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Phasors' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith('i2'))
  })

  it('shows unfinished items from past weeks that can only be checked off', async () => {
    const { onToggle } = renderView({ items: [item({ id: 'old', weekStart: '2026-11-02', text: 'Op-amps' })] })
    expect(screen.getByText('Unfinished from earlier weeks')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Delete: Op-amps' })).toBeNull()
    fireEvent.click(screen.getByLabelText('Mark done: Op-amps'))
    await waitFor(() => expect(onToggle).toHaveBeenCalledWith('old', true))
  })

  it('says all done when the week is finished', () => {
    renderView({ items: [item({ done: true })] })
    expect(screen.getByText('All done')).toBeTruthy()
    expect(screen.queryByText('Unfinished from earlier weeks')).toBeNull()
  })
})
