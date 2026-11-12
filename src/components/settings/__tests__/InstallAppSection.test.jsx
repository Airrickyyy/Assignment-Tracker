import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }))
const { InstallAppSection } = await import('../SettingsView')

function offerInstall(outcome = 'accepted') {
  const event = new Event('beforeinstallprompt')
  event.prompt = vi.fn(() => Promise.resolve())
  event.userChoice = Promise.resolve({ outcome })
  act(() => { window.dispatchEvent(event) })
  return event
}

describe('InstallAppSection', () => {
  it('explains the address-bar install when the browser has not offered it', () => {
    render(<InstallAppSection />)
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
    expect(screen.getByText(/install icon at the right of the address bar/)).toBeTruthy()
  })

  it("shows Install once the browser offers it, and uses the browser's prompt once", async () => {
    render(<InstallAppSection />)
    const event = offerInstall()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Install' })) })
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
  })
})

describe('InstallAppSection on Apple devices', () => {
  it('gives the Safari Home Screen steps on an iPhone', () => {
    const ua = vi.spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')
    render(<InstallAppSection />)
    expect(screen.getByText(/Share → Add to Home Screen/)).toBeTruthy()
    ua.mockRestore()
  })
})
