import { describe, it, expect, vi } from 'vitest'
import { RequestsPausedError, createGuardedFetch } from '../requestGuard'

function setup(options = {}) {
  let t = 0
  const base = vi.fn().mockResolvedValue('ok')
  const onTrip = vi.fn()
  const guarded = createGuardedFetch(base, { limit: 5, windowMs: 1000, cooldownMs: 10_000, repeatWindowMs: 60_000, now: () => t, onTrip, ...options })
  return { guarded, base, onTrip, advance: ms => { t += ms } }
}

describe('createGuardedFetch', () => {
  it('passes normal traffic through', async () => {
    const { guarded, base, advance } = setup()
    for (let i = 0; i < 20; i++) {
      await expect(guarded('/x')).resolves.toBe('ok')
      advance(300) // ~3 per second, under 5 per second
    }
    expect(base).toHaveBeenCalledTimes(20)
  })

  it('pauses after a burst and blocks without touching the network', async () => {
    const { guarded, base, onTrip, advance } = setup()
    for (let i = 0; i < 5; i++) await guarded('/x')
    await expect(guarded('/x')).rejects.toBeInstanceOf(RequestsPausedError)
    expect(onTrip).toHaveBeenCalledWith({ until: 10_000, count: 6 })
    advance(5000)
    await expect(guarded('/x')).rejects.toBeInstanceOf(RequestsPausedError)
    expect(base).toHaveBeenCalledTimes(5)
  })

  it('resumes after the cooldown', async () => {
    const { guarded, advance } = setup()
    for (let i = 0; i < 6; i++) await guarded('/x').catch(() => {})
    advance(10_001)
    await expect(guarded('/x')).resolves.toBe('ok')
  })

  it('stays paused until restart when it trips again within the hour', async () => {
    const { guarded, onTrip, advance } = setup()
    for (let i = 0; i < 6; i++) await guarded('/x').catch(() => {})
    advance(10_001)
    for (let i = 0; i < 6; i++) await guarded('/x').catch(() => {})
    expect(onTrip).toHaveBeenLastCalledWith({ until: Infinity, count: 6 })
    advance(24 * 60 * 60_000)
    await expect(guarded('/x')).rejects.toBeInstanceOf(RequestsPausedError)
  })

  it('a loop is cut off after limit + 1 requests', async () => {
    const { guarded, base } = setup({ limit: 150, windowMs: 60_000 })
    for (let i = 0; i < 10_000; i++) await guarded('/x').catch(() => {})
    expect(base).toHaveBeenCalledTimes(150)
  })
})
