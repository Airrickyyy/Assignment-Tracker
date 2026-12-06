import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { describe, it, expect, afterEach } from 'vitest'
import AssignmentsView from '../AssignmentsView'
import Dashboard from '../../dashboard/Dashboard'

afterEach(cleanup)

const ITEMS = [
  { id: 'late', title: 'Late lab',  course: 'EOM', dueDate: '2026-10-11', priority: 'high', status: 'overdue' },
  { id: 'next', title: 'Next push', course: 'CMP', dueDate: '2026-10-13', priority: 'low',  status: 'pending' },
  { id: 'done', title: 'Old quiz',  course: 'HIS', dueDate: '2026-10-01', priority: 'low',  status: 'completed' },
]
const noop = () => {}

function titles() {
  return [...document.querySelectorAll('.assignment-title')].map(el => el.textContent)
}

describe('AssignmentsView tabs', () => {
  it('opens on Upcoming, listed first, showing only what is still to do', () => {
    render(<AssignmentsView assignments={ITEMS} toggleAssignment={noop} />)
    const tabs = screen.getAllByRole('tab').map(t => t.textContent)
    expect(tabs).toEqual(['Upcoming', 'Overdue', 'Completed', 'All'])
    expect(screen.getByRole('tab', { name: 'Upcoming' }).getAttribute('aria-selected')).toBe('true')
    expect(titles()).toEqual(['Next push'])
  })

  it('opens on the tab the app asks for', () => {
    render(<AssignmentsView assignments={ITEMS} toggleAssignment={noop} filter="overdue" onFilterChange={noop} />)
    expect(screen.getByRole('tab', { name: 'Overdue' }).getAttribute('aria-selected')).toBe('true')
    expect(titles()).toEqual(['Late lab'])
  })
})

describe('Dashboard "View overdue"', () => {
  it('asks for the Overdue tab, not All', () => {
    const calls = []
    render(
      <Dashboard
        assignments={ITEMS}
        toggleAssignment={noop}
        settings={{ overdueReminder: 'banner' }}
        onNavigate={(...args) => calls.push(args)}
      />,
    )
    fireEvent.click(screen.getByText('View overdue'))
    expect(calls).toEqual([['assignments', 'overdue']])
  })
})
