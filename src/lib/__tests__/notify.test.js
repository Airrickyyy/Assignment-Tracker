import { describe, it, expect, vi, beforeEach } from 'vitest'

const platform = vi.hoisted(() => ({ isDesktopApp: false }))
vi.mock('../platform', () => platform)

const { showNotification } = await import('../notify')

class FakeNotification {
  static instances = []
  static permission = 'granted'
  constructor(title, options) {
    this.title = title
    this.options = options
    this.close = vi.fn()
    FakeNotification.instances.push(this)
  }
}

// The desktop plugin's stand-in: no close(), and onclick never fires.
function TauriNotification(title, options) {
  FakeNotification.instances.push({ title, options })
}
TauriNotification.permission = 'granted'

beforeEach(() => {
  FakeNotification.instances = []
  FakeNotification.permission = 'granted'
  platform.isDesktopApp = false
  global.Notification = FakeNotification
})

describe('showNotification', () => {
  it('does nothing without permission', () => {
    FakeNotification.permission = 'default'
    showNotification('Hi')()
    expect(FakeNotification.instances).toHaveLength(0)
  })

  it('in a browser: uses the web icon, wires the click and can close', () => {
    const onClick = vi.fn()
    window.focus = vi.fn()
    const close = showNotification('Due soon: Lab 4', { body: 'ELEC 2501', tag: 't', onClick })
    const n = FakeNotification.instances[0]
    expect(n.options).toEqual({ body: 'ELEC 2501', tag: 't', icon: '/favicon.svg' })
    n.onclick()
    expect(onClick).toHaveBeenCalled()
    close()
    expect(n.close).toHaveBeenCalled()
  })

  it('in the desktop app: no web icon, and closing is a safe no-op', () => {
    platform.isDesktopApp = true
    global.Notification = TauriNotification
    const close = showNotification('Break over', { tag: 'jarvis-focus', onClick: vi.fn() })
    expect(FakeNotification.instances[0].options).toEqual({ body: undefined, tag: 'jarvis-focus' })
    expect(() => close()).not.toThrow()
  })
})
