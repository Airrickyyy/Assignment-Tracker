// "Install JARVIS" for the web version (Chrome/Edge install the site as an app
// via public/manifest.webmanifest). The browser fires `beforeinstallprompt`
// once, early, so it's captured at import time (main.jsx) and kept until
// Settings asks for it.

let deferredPrompt = null
const listeners = new Set()

function notify() {
  listeners.forEach(fn => fn())
}

/** True when already running as the installed app (its own window). */
export function isInstalledApp() {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
}

/** 'ios' (iPhone/iPad), 'mac-safari', or null — Safari has no install prompt, only menus. */
export function appleInstallKind() {
  if (typeof navigator === 'undefined') return null
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; touch support tells them apart.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'mac-safari'
  return null
}

/** True when the browser has offered to install and the prompt is unused. */
export function canInstallApp() {
  return deferredPrompt !== null
}

/** Shows the browser's install dialog; resolves 'accepted' | 'dismissed' | 'unavailable'. */
export async function installApp() {
  const prompt = deferredPrompt
  if (!prompt) return 'unavailable'
  deferredPrompt = null
  notify()
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  return outcome
}

/** Calls `fn` when install availability changes; returns an unsubscribe. */
export function onInstallChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault()
    deferredPrompt = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
  })
}
