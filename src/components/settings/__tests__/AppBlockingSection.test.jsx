import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const installBlocker = vi.fn()
const uninstallBlocker = vi.fn()
vi.mock('../../../lib/appBlocker', () => ({
  installBlocker: (...a) => installBlocker(...a),
  uninstallBlocker: (...a) => uninstallBlocker(...a),
}))

const { AppBlockingSection } = await import('../SettingsView')

const status = o => ({ supported: true, installed: true, requested: false, active: false, ...o })

describe('AppBlockingSection', () => {
  beforeEach(() => { installBlocker.mockReset(); uninstallBlocker.mockReset() })

  it('says desktop only in a browser', () => {
    render(<AppBlockingSection blocker={{ supported: false }} />)
    expect(screen.getByText('Desktop app only')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('sets up blocking and reports the new status', async () => {
    const next = status()
    installBlocker.mockResolvedValue(next)
    const onChange = vi.fn()
    render(<AppBlockingSection blocker={status({ installed: false })} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Set up blocking' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(next))
  })

  it('shows a declined admin prompt as an error', async () => {
    installBlocker.mockRejectedValue('Admin approval was declined.')
    render(<AppBlockingSection blocker={status({ installed: false })} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Set up blocking' }))
    expect(await screen.findByText('Admin approval was declined.')).toBeTruthy()
  })

  it('cannot be removed while blocking', () => {
    render(<AppBlockingSection blocker={status({ requested: true, active: true })} />)
    expect(screen.getByText('Blocking now')).toBeTruthy()
    expect(screen.getByText('Finish your learning list to unblock.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove blocker' }).disabled).toBe(true)
  })

  it('can be removed when not blocking', async () => {
    uninstallBlocker.mockResolvedValue(status({ installed: false }))
    const onChange = vi.fn()
    render(<AppBlockingSection blocker={status()} onChange={onChange} />)
    expect(screen.getByText('Ready')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove blocker' }))
    await waitFor(() => expect(onChange).toHaveBeenCalled())
  })
})
