// Circuit breaker for every Supabase request (REST, auth, Edge Functions).
//
// Why: in Oct 2026 a render loop re-saved preferences nonstop while the
// desktop app sat in the tray, sending millions of requests (17 GB egress on
// a 5 GB free plan) and putting the project on probation. Whatever the next
// bug is, this caps the damage: normal use is a handful of requests a minute,
// so a burst far above that means a loop, and the app stops talking to
// Supabase instead of hammering it.
//
// - More than `limit` requests in `windowMs` → paused for `cooldownMs`.
// - Tripping again within `repeatWindowMs` → paused until the app restarts.
// While paused, requests fail fast without touching the network.

export const GUARD_DEFAULTS = {
  limit:          150,
  windowMs:       60_000,
  cooldownMs:     10 * 60_000,
  repeatWindowMs: 60 * 60_000,
}

export const PAUSED_EVENT = 'jarvis:requests-paused'

export class RequestsPausedError extends Error {
  constructor(until) {
    super(until === Infinity
      ? 'JARVIS stopped contacting the server after unusually many requests. Restart the app.'
      : 'JARVIS paused contacting the server for a few minutes after unusually many requests.')
    this.name = 'RequestsPausedError'
    this.until = until
  }
}

/**
 * Wrap `baseFetch` with the breaker. `onTrip({ until, count })` runs once per
 * trip (until = Infinity when paused for good). `now` is injectable for tests.
 */
export function createGuardedFetch(baseFetch, {
  limit = GUARD_DEFAULTS.limit,
  windowMs = GUARD_DEFAULTS.windowMs,
  cooldownMs = GUARD_DEFAULTS.cooldownMs,
  repeatWindowMs = GUARD_DEFAULTS.repeatWindowMs,
  now = () => Date.now(),
  onTrip = () => {},
} = {}) {
  let stamps = []        // request times inside the current window
  let pausedUntil = 0
  let lastTrip = -Infinity

  return function guardedFetch(input, init) {
    const t = now()
    if (t < pausedUntil) return Promise.reject(new RequestsPausedError(pausedUntil))

    stamps = stamps.filter(s => t - s < windowMs)
    stamps.push(t)
    if (stamps.length > limit) {
      pausedUntil = t - lastTrip < repeatWindowMs ? Infinity : t + cooldownMs
      lastTrip = t
      const count = stamps.length
      stamps = []
      onTrip({ until: pausedUntil, count })
      return Promise.reject(new RequestsPausedError(pausedUntil))
    }
    return baseFetch(input, init)
  }
}
