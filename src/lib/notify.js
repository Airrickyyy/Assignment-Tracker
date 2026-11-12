// One place that shows an OS notification, in a browser tab or the desktop app.
//
// In the desktop app tauri-plugin-notification replaces window.Notification
// with a Windows toast: the object it returns has no close() and never fires
// onclick (clicks are handled in src-tauri/src/lib.rs), and the web icon path
// means nothing to Windows, which uses the app icon instead.

import { isDesktopApp } from './platform'

export function canNotify() {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted'
}

/**
 * Show a notification if permission is granted. `onClick` runs in browsers
 * only. Returns a close function (a no-op where closing isn't possible).
 */
export function showNotification(title, { body, tag, onClick } = {}) {
  if (!canNotify()) return () => {}
  try {
    const n = new Notification(title, {
      body,
      tag, // deduplicates at the OS level in browsers
      ...(isDesktopApp ? {} : { icon: '/favicon.svg' }),
    })
    if (onClick && !isDesktopApp) {
      n.onclick = () => {
        window.focus()
        onClick()
        n.close()
      }
    }
    return () => n.close?.()
  } catch (err) {
    console.warn('Notification() failed:', err)
    return () => {}
  }
}
