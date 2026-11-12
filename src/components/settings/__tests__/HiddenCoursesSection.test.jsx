import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }))
const { HiddenCoursesSection } = await import('../SettingsView')

function setup(hiddenCourses = []) {
  const updateSettings = vi.fn()
  render(<HiddenCoursesSection hiddenCourses={hiddenCourses} updateSettings={updateSettings} />)
  return updateSettings
}

describe('HiddenCoursesSection', () => {
  it('turns off a typed course code, normalized', () => {
    const updateSettings = setup(['SYSC 1006'])
    fireEvent.change(screen.getByLabelText('Turn off a course'), { target: { value: 'chem1101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(updateSettings).toHaveBeenCalledWith({ hiddenCourses: ['CHEM 1101', 'SYSC 1006'] })
  })

  it('rejects text that is not a course code', () => {
    const updateSettings = setup()
    fireEvent.change(screen.getByLabelText('Turn off a course'), { target: { value: 'chemistry' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(updateSettings).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('CHEM 1101')
  })

  it('does not add a course twice', () => {
    const updateSettings = setup(['CHEM 1101'])
    fireEvent.change(screen.getByLabelText('Turn off a course'), { target: { value: 'CHEM 1101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('turns a course back on', () => {
    const updateSettings = setup(['CHEM 1101', 'SYSC 1006'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Turn on' })[0])
    expect(updateSettings).toHaveBeenCalledWith({ hiddenCourses: ['SYSC 1006'] })
  })
})
