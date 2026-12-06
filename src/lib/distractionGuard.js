// Instagram detection during focus sessions (desktop app only).
// The Rust side (src-tauri/src/distraction.rs) watches the window in front
// while a focus timer/stopwatch runs and emits DISTRACTION_EVENT when it's
// Instagram; App stops the timer and shows one of these quotes.
// All local — no Supabase requests. In a browser every call is a no-op
// (a web page can't see other tabs or apps).

import { invoke } from '@tauri-apps/api/core'
import { isDesktopApp } from './platform'

export const DISTRACTION_EVENT = 'jarvis:distraction'

export const MOTIVATIONAL_QUOTES = [
  { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
  { text: 'It always seems impossible until it’s done.', author: 'Nelson Mandela' },
  { text: 'Well done is better than well said.', author: 'Benjamin Franklin' },
  { text: 'You don’t have to be great to start, but you have to start to be great.', author: 'Zig Ziglar' },
  { text: 'Discipline is choosing between what you want now and what you want most.', author: 'Abraham Lincoln (attributed)' },
  { text: 'Success is the sum of small efforts, repeated day in and day out.', author: 'Robert Collier' },
  { text: 'The future depends on what you do today.', author: 'Mahatma Gandhi' },
  { text: 'Don’t watch the clock; do what it does. Keep going.', author: 'Sam Levenson' },
  { text: 'Quality is not an act, it is a habit.', author: 'Will Durant' },
  { text: 'Either you run the day or the day runs you.', author: 'Jim Rohn' },
  { text: 'Focus on being productive instead of busy.', author: 'Tim Ferriss' },
  { text: 'The expert in anything was once a beginner.', author: 'Helen Hayes' },
  { text: 'Starve your distractions, feed your focus.', author: 'Unknown' },
  { text: 'Instagram will still be there in 25 minutes. This grade won’t wait.', author: 'JARVIS' },
  { text: 'Future you is watching. Make them proud.', author: 'JARVIS' },
  { text: 'You’re one focused hour away from a better week.', author: 'JARVIS' },
]

/** A random quote; `random` is injectable for tests. */
export function pickQuote(random = Math.random) {
  return MOTIVATIONAL_QUOTES[Math.floor(random() * MOTIVATIONAL_QUOTES.length) % MOTIVATIONAL_QUOTES.length]
}

/** Turn the desktop Instagram watch on/off. */
export function setDistractionWatch(on) {
  if (!isDesktopApp) return Promise.resolve()
  return invoke('distraction_watch', { on: Boolean(on) })
}
