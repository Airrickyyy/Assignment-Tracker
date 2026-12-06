import { describe, it, expect } from 'vitest'
import { MOTIVATIONAL_QUOTES, pickQuote, setDistractionWatch } from '../distractionGuard'

describe('distraction guard', () => {
  it('picks a quote with text and author, never out of range', () => {
    expect(pickQuote(() => 0)).toBe(MOTIVATIONAL_QUOTES[0])
    expect(pickQuote(() => 0.999999)).toBe(MOTIVATIONAL_QUOTES.at(-1))
    for (const q of MOTIVATIONAL_QUOTES) {
      expect(q.text.length).toBeGreaterThan(0)
      expect(q.author.length).toBeGreaterThan(0)
    }
  })

  it('is a no-op in the browser', async () => {
    await expect(setDistractionWatch(true)).resolves.toBeUndefined()
  })
})
