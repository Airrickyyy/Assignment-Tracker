// Bridge to the desktop app's Instagram/YouTube blocker (src-tauri/src/blocker.rs).
// Everything is local to this computer: no Supabase requests. In a browser
// every call is a no-op and the status reports "not supported".

import { invoke } from '@tauri-apps/api/core'
import { isDesktopApp } from './platform'

/** { supported, installed, requested, active } */
export const UNSUPPORTED = { supported: false, installed: false, requested: false, active: false }

export function getBlockerStatus() {
  if (!isDesktopApp) return Promise.resolve(UNSUPPORTED)
  return invoke('blocker_status')
}

/** Ask for blocking on/off; applied by the Windows task within a minute. */
export function setBlockRequested(on) {
  if (!isDesktopApp) return Promise.resolve(UNSUPPORTED)
  return invoke('blocker_set_requested', { on })
}

/** One-time setup; Windows asks for admin approval. Rejects with a message. */
export function installBlocker() {
  if (!isDesktopApp) return Promise.resolve(UNSUPPORTED)
  return invoke('blocker_install')
}

/** Removes the blocker; refused while blocking is on. Asks for admin approval. */
export function uninstallBlocker() {
  if (!isDesktopApp) return Promise.resolve(UNSUPPORTED)
  return invoke('blocker_uninstall')
}
