import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_SETTINGS } from '../../lib/storage'
import {
  fetchBrightspaceStatus,
  normalizeFeedUrl,
  removeBrightspaceFeed,
  saveBrightspaceFeed,
  syncBrightspaceNow,
} from '../../lib/brightspaceRepo'
import {
  disconnectGoogleCalendar,
  fetchGoogleCalendarStatus,
  startGoogleConnect,
  syncGoogleCalendarNow,
} from '../../lib/googleCalendarRepo'
import { COURSE_PALETTE, courseKey } from '../../lib/courseColors'
import { isDesktopApp } from '../../lib/platform'
import { showNotification } from '../../lib/notify'
import { hiddenKey, normalizeCourseCode } from '../../../supabase/functions/_shared/hiddenCourses.js'
import { isStartWithWindowsOn, setStartWithWindows } from '../../lib/desktop'
import { installBlocker, uninstallBlocker } from '../../lib/appBlocker'
import { appleInstallKind, canInstallApp, installApp, isInstalledApp, onInstallChange } from '../../lib/installApp'
import './SettingsView.css'

// Build time injected by vite.config.js (`define`).
const BUILD_LABEL = typeof __JARVIS_BUILD__ === 'string'
  ? new Date(__JARVIS_BUILD__).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })
  : 'unknown'

const PRIORITY_OPTIONS = [
  { value: 'low',    label: 'Low'    },
  { value: 'medium', label: 'Medium' },
  { value: 'high',   label: 'High'   },
]

const REMINDER_OPTIONS = [
  { value: 'banner', label: 'Dashboard banner' },
  { value: 'none',   label: 'None'             },
]

function SettingsSection({ title, description, children }) {
  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <h2 className="settings-section-title">{title}</h2>
        {description && <p className="settings-section-desc">{description}</p>}
      </div>
      <div className="settings-items">{children}</div>
    </div>
  )
}

function SettingsRow({ label, description, children }) {
  return (
    <div className="settings-row">
      <div className="settings-row-label">
        <span className="settings-label">{label}</span>
        {description && <span className="settings-desc">{description}</span>}
      </div>
      <div className="settings-row-control">{children}</div>
    </div>
  )
}

function SegmentedControl({ options, value, onChange, variant }) {
  return (
    <div className="seg-control">
      {options.map(o => (
        <button
          key={o.value}
          className={[
            'seg-option',
            value === o.value ? 'active' : '',
            variant ? `seg--${o.value}` : '',
          ].join(' ')}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({ value, onChange }) {
  return (
    <button
      className={`toggle-btn ${value ? 'active' : ''}`}
      onClick={() => onChange(!value)}
      aria-pressed={value}
      role="switch"
      aria-label={value ? 'On' : 'Off'}
    >
      <span className="toggle-knob" />
    </button>
  )
}

const PUSH_STATUS = {
  active:       { label: 'Active',         tone: 'ok'    },
  registering:  { label: 'Connecting…',    tone: 'off'   },
  inactive:     { label: 'Off',            tone: 'off'   },
  unconfigured: { label: 'Not configured', tone: 'warn'  },
  unsupported:  { label: isDesktopApp ? 'Browser only' : 'Not supported', tone: 'warn' },
  error:        { label: 'Error',          tone: 'error' },
}

function BackgroundRemindersRow({ pushStatus }) {
  const { label, tone } = PUSH_STATUS[pushStatus] ?? PUSH_STATUS.inactive
  return (
    <>
      <SettingsRow
        label="Background Reminders"
        description="Get reminders even when JARVIS isn't open, as long as your browser is running."
      >
        <span className={`notif-status-tag notif-status-tag--${tone}`}>{label}</span>
      </SettingsRow>
      {pushStatus === 'error' && (
        <p className="notif-hint">
          JARVIS couldn't register this browser for background reminders. Reload to retry;
          if it keeps failing, check the browser console.
        </p>
      )}
      {pushStatus === 'unconfigured' && (
        <p className="notif-hint">
          Background reminders aren't set up for this deployment yet (missing VAPID public key).
        </p>
      )}
    </>
  )
}

function DesktopNotifSection({ settings, updateSettings, pushStatus }) {
  const supported = 'Notification' in window
  // Local state so the section re-renders when the prompt is answered
  // (updateSettings skips no-op patches, so it can't be used to force that).
  const [permission, setPermission] = useState(() => (supported ? Notification.permission : 'unsupported'))

  function requestPermission() {
    Notification.requestPermission().then(() => {
      setPermission(Notification.permission)
      if (Notification.permission === 'granted') {
        updateSettings({ desktopNotificationsEnabled: true })
      }
    })
  }

  function sendTest() {
    const close = showNotification('JARVIS Test', {
      body: 'Desktop notifications are working.',
      tag: 'jarvis-test',
    })
    setTimeout(close, 4000)
  }

  if (!supported) {
    return (
      <SettingsRow
        label="Desktop Notifications"
        description="Receive OS-level alerts for upcoming and overdue assignments."
      >
        <span className="notif-status-tag notif-status-tag--warn">Not supported</span>
      </SettingsRow>
    )
  }

  if (permission === 'denied') {
    return (
      <>
        <SettingsRow
          label="Desktop Notifications"
          description="Receive OS-level alerts for upcoming and overdue assignments."
        >
          <span className="notif-status-tag notif-status-tag--error">Blocked</span>
        </SettingsRow>
        <p className="notif-hint">
          Notifications are blocked. To unblock: click the lock icon in your browser address bar,
          set Notifications to Allow, then reload JARVIS.
        </p>
      </>
    )
  }

  if (permission === 'default') {
    return (
      <SettingsRow
        label="Desktop Notifications"
        description="Receive OS-level alerts for upcoming and overdue assignments."
      >
        <button className="btn-notif-request" onClick={requestPermission}>
          Request Permission
        </button>
      </SettingsRow>
    )
  }

  // permission === 'granted'
  return (
    <>
      <SettingsRow
        label="Desktop Notifications"
        description="Receive OS-level alerts for upcoming and overdue assignments."
      >
        <div className="notif-granted-controls">
          {settings.desktopNotificationsEnabled
            ? <span className="notif-status-tag notif-status-tag--ok">Allowed</span>
            : <span className="notif-status-tag notif-status-tag--off">Disabled</span>}
          <Toggle
            value={settings.desktopNotificationsEnabled}
            onChange={val => updateSettings({ desktopNotificationsEnabled: val })}
          />
          <button className="btn-notif-test" onClick={sendTest}>
            Test
          </button>
        </div>
      </SettingsRow>
      <p className="notif-hint">
        Note: Windows Focus Assist / Do Not Disturb may suppress notifications even when allowed.
      </p>
      <BackgroundRemindersRow pushStatus={pushStatus} />
    </>
  )
}

const APPLE_INSTALL_HINT = {
  ios: 'In Safari, tap Share → Add to Home Screen, then open JARVIS from the Home Screen.',
  'mac-safari': 'In Safari, choose File → Add to Dock.',
}

export function InstallAppSection() {
  const [available, setAvailable] = useState(canInstallApp)
  const installed = isInstalledApp()

  useEffect(() => onInstallChange(() => setAvailable(canInstallApp())), [])

  return (
    <SettingsSection
      title="Install JARVIS"
      description="Install this website as an app: its own window, taskbar and Start menu icon, always up to date."
    >
      <SettingsRow
        label={installed ? 'Installed' : 'Install as an app'}
        description={installed
          ? 'You are using the installed app.'
          : available
            ? 'Chrome or Edge will ask to confirm.'
            : APPLE_INSTALL_HINT[appleInstallKind()] ?? 'In Chrome or Edge, use the install icon at the right of the address bar (or menu → Cast, save and share → Install).'}
      >
        {!installed && available && (
          <button className="btn-notif-test" onClick={() => installApp()}>Install</button>
        )}
      </SettingsRow>
    </SettingsSection>
  )
}

/**
 * Instagram/YouTube blocking (weekly learning list, Part 2). Desktop app on
 * Windows only; one-time setup needs admin approval. Can't be removed while
 * blocking is on: only finishing the list unblocks (user decision 2026-11-12).
 */
export function AppBlockingSection({ blocker, onChange }) {
  const [busy,  setBusy]  = useState(false)
  const [error, setError] = useState(null)

  async function run(action) {
    setError(null)
    setBusy(true)
    try {
      onChange?.(await action())
    } catch (err) {
      setError(String(err?.message ?? err))
    } finally {
      setBusy(false)
    }
  }

  const description = "When last week's learning list isn't finished by Sunday 11:59 PM, Instagram and YouTube are blocked on this computer until it is."

  if (!blocker?.supported) {
    return (
      <SettingsSection title="Instagram & YouTube Blocking" description={description}>
        <SettingsRow label="Desktop app only" description="Blocking works in the JARVIS desktop app on Windows." />
      </SettingsSection>
    )
  }

  const blocking = blocker.requested || blocker.active
  return (
    <SettingsSection title="Instagram & YouTube Blocking" description={description}>
      {!blocker.installed ? (
        <SettingsRow
          label="Not set up"
          description="One-time setup. Windows asks for admin approval because blocking changes a system file (hosts)."
        >
          <button className="btn-notif-test" onClick={() => run(installBlocker)} disabled={busy}>
            {busy ? 'Waiting for approval…' : 'Set up blocking'}
          </button>
        </SettingsRow>
      ) : (
        <SettingsRow
          label={blocking ? 'Blocking now' : 'Ready'}
          description={blocker.requested && !blocker.active
            ? 'Starting: takes effect within a minute.'
            : !blocker.requested && blocker.active
              ? 'Unblocking: takes effect within a minute.'
              : blocking
                ? 'Finish your learning list to unblock.'
                : 'Instagram and YouTube work normally. Removing the blocker asks for admin approval.'}
        >
          <button
            className="btn-notif-test"
            onClick={() => run(uninstallBlocker)}
            disabled={busy || blocker.requested}
            title={blocker.requested ? 'Finish your learning list first' : undefined}
          >
            {busy ? 'Waiting for approval…' : 'Remove blocker'}
          </button>
        </SettingsRow>
      )}
      {error && <p className="notif-hint bs-notice bs-notice--error" role="status">{error}</p>}
    </SettingsSection>
  )
}

function StartWithWindowsSection() {
  // null = still checking
  const [on,    setOn]    = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    isStartWithWindowsOn().then(setOn).catch(() => setOn(false))
  }, [])

  async function change(next) {
    setError(null)
    try {
      await setStartWithWindows(next)
      setOn(await isStartWithWindowsOn())
    } catch {
      setError('Windows did not accept the change. Try again, or check Task Manager → Startup apps.')
    }
  }

  return (
    <SettingsSection
      title="Desktop App"
      description="How the JARVIS desktop app runs on this computer."
    >
      <SettingsRow
        label="Start with Windows"
        description="Open JARVIS in the tray when you sign in, so reminders arrive without opening it yourself."
      >
        {on !== null && <Toggle value={on} onChange={change} />}
      </SettingsRow>
      {error && <p className="notif-hint bs-notice bs-notice--error" role="status">{error}</p>}
    </SettingsSection>
  )
}

export function HiddenCoursesSection({ hiddenCourses = [], updateSettings }) {
  const [input, setInput] = useState('')
  const [error, setError] = useState(null)

  function hide(e) {
    e.preventDefault()
    const code = normalizeCourseCode(input)
    if (!code) { setError('Type a course code like CHEM 1101.'); return }
    setError(null)
    setInput('')
    if (hiddenCourses.some(c => hiddenKey(c) === hiddenKey(code))) return
    updateSettings({ hiddenCourses: [...hiddenCourses, code].sort() })
  }

  function show(code) {
    updateSettings({ hiddenCourses: hiddenCourses.filter(c => c !== code) })
  }

  return (
    <SettingsSection
      title="Turned-off Courses"
      description="Hide a course everywhere: its assignments and classes, reminders and Google Calendar events. Brightspace stops importing it. Nothing is deleted; turn it back on to see everything again."
    >
      <form className="settings-row hidden-course-form" onSubmit={hide} noValidate>
        <div className="settings-row-label">
          <label className="settings-label" htmlFor="hidden-course-input">Turn off a course</label>
          <span className="settings-desc">Course code, e.g. CHEM 1101.</span>
        </div>
        <div className="settings-row-control">
          <input
            id="hidden-course-input"
            className="hidden-course-input"
            value={input}
            onChange={e => { setInput(e.target.value); setError(null) }}
            placeholder="CHEM 1101"
            autoComplete="off"
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? 'hidden-course-error' : undefined}
          />
          <button type="submit" className="btn-notif-test">Turn off</button>
        </div>
      </form>
      {error && <p id="hidden-course-error" className="notif-hint bs-notice bs-notice--error" role="alert">{error}</p>}
      {hiddenCourses.length > 0 && (
        <ul className="hidden-course-list" aria-label="Turned-off courses">
          {hiddenCourses.map(code => (
            <li key={code} className="hidden-course">
              <span>{code}</span>
              <button type="button" className="btn-notif-test" onClick={() => show(code)}>
                Turn on
              </button>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

function CourseColorsSection({ courses, courseColors, updateSettings }) {
  const [selected, setSelected] = useState('')
  // The chosen course may disappear when its last assignment is deleted.
  const course = courses.includes(selected) ? selected : ''
  const current = course ? courseColors?.[courseKey(course)] : undefined

  function pick(slot) {
    updateSettings({ courseColors: { ...courseColors, [courseKey(course)]: slot } })
  }

  return (
    <SettingsSection
      title="Courses"
      description="Each course gets a color automatically."
    >
      {courses.length === 0 ? (
        <p className="notif-hint course-colors-empty">Courses appear here once you have assignments.</p>
      ) : (
        <>
          <SettingsRow label="Change course color">
            <select
              className="form-input form-select course-color-select"
              aria-label="Course"
              value={course}
              onChange={e => setSelected(e.target.value)}
            >
              <option value="">Choose a course…</option>
              {courses.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </SettingsRow>
          {course && (
            <div className="course-color-picker" role="radiogroup" aria-label={`Color for ${course}`}>
              {COURSE_PALETTE.map((c, i) => (
                <button
                  key={c.hex}
                  type="button"
                  role="radio"
                  aria-checked={current === i}
                  aria-label={c.name}
                  title={c.name}
                  className={`course-color-option${current === i ? ' is-selected' : ''}`}
                  style={{ '--swatch': c.hex }}
                  onClick={() => pick(i)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </SettingsSection>
  )
}

function formatSyncedAt(iso) {
  if (!iso) return 'Not synced yet'
  return `Last synced ${new Date(iso).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })}`
}

function BrightspaceSection({ onSynced }) {
  // undefined = loading, null = no link saved, object = connected
  const [status,  setStatus]  = useState(undefined)
  const [editing, setEditing] = useState(false)
  const [input,   setInput]   = useState('')
  const [busy,    setBusy]    = useState(false)
  const [notice,  setNotice]  = useState(null) // { tone: 'ok' | 'error', text }

  const refresh = useCallback(() => (
    fetchBrightspaceStatus()
      .then(setStatus)
      .catch(() => {
        setStatus(null)
        setNotice({ tone: 'error', text: 'Could not load Brightspace status. Has migration 006 been run?' })
      })
  ), [])

  useEffect(() => { refresh() }, [refresh])

  async function runSync() {
    setBusy(true)
    setNotice(null)
    const result = await syncBrightspaceNow()
    setNotice({ tone: result?.ok ? 'ok' : 'error', text: result?.message ?? 'Sync finished.' })
    if (result?.ok) onSynced?.()
    await refresh()
    setBusy(false)
  }

  async function connect(e) {
    e.preventDefault()
    const url = normalizeFeedUrl(input)
    if (!url) {
      setNotice({ tone: 'error', text: 'That doesn\'t look like a Brightspace calendar link (it should contain /d2l/le/calendar/feed/).' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await saveBrightspaceFeed(url)
    } catch {
      setNotice({ tone: 'error', text: 'Could not save the link. Check it and try again.' })
      setBusy(false)
      return
    }
    setInput('')
    setEditing(false)
    await runSync()
  }

  async function disconnect() {
    setBusy(true)
    setNotice(null)
    try {
      await removeBrightspaceFeed()
      setNotice({ tone: 'ok', text: 'Disconnected. Imported assignments were kept.' })
      await refresh()
    } catch {
      setNotice({ tone: 'error', text: 'Could not disconnect. Try again.' })
    }
    setBusy(false)
  }

  const connected = status != null
  const showForm  = status === null || editing

  return (
    <SettingsSection
      title="Brightspace"
      description="Import due dates from your Brightspace calendar. JARVIS checks for new and changed deadlines every few hours."
    >
      {connected && (
        <SettingsRow
          label="Calendar feed"
          description={`${formatSyncedAt(status.lastSyncedAt)}${status.lastMessage ? ` · ${status.lastMessage}` : ''}`}
        >
          <div className="notif-granted-controls">
            {status.lastStatus === 'error'
              ? <span className="notif-status-tag notif-status-tag--error">Error</span>
              : <span className="notif-status-tag notif-status-tag--ok">Connected</span>}
            <button className="btn-notif-test" onClick={runSync} disabled={busy}>
              {busy ? 'Syncing…' : 'Sync now'}
            </button>
            <button className="btn-notif-test" onClick={() => setEditing(v => !v)} disabled={busy}>
              {editing ? 'Cancel' : 'Change link'}
            </button>
            <button className="btn-notif-test" onClick={disconnect} disabled={busy}>
              Disconnect
            </button>
          </div>
        </SettingsRow>
      )}

      {showForm && status !== undefined && (
        <form className="bs-connect" onSubmit={connect}>
          <p className="bs-steps">
            In Brightspace, open <strong>Calendar</strong> → <strong>Subscribe</strong> → choose{' '}
            <strong>All Courses</strong>, then copy the link and paste it here. The link is private, like a
            password: JARVIS stores it on the server and never shows it again.
          </p>
          <div className="bs-connect-row">
            <input
              className="form-input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://brightspace…/d2l/le/calendar/feed/user/feed.ics?token=…"
              value={input}
              onChange={e => setInput(e.target.value)}
              aria-label="Brightspace calendar feed link"
            />
            <button className="btn-notif-request" type="submit" disabled={busy || !input.trim()}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </div>
        </form>
      )}

      {notice && (
        <p className={`notif-hint bs-notice bs-notice--${notice.tone}`} role="status">{notice.text}</p>
      )}
    </SettingsSection>
  )
}

// After "Connect", Google's consent page opens elsewhere; check back this
// often (and when the window regains focus) until the link shows connected.
const GOOGLE_POLL_MS    = 3000
const GOOGLE_POLL_LIMIT = 100 // ~5 minutes

function GoogleCalendarSection() {
  // undefined = loading, null = never connected, object = status row
  const [status,  setStatus]  = useState(undefined)
  const [waiting, setWaiting] = useState(false)
  const [busy,    setBusy]    = useState(false)
  const [notice,  setNotice]  = useState(null) // { tone: 'ok' | 'error', text }

  const refresh = useCallback(() => (
    fetchGoogleCalendarStatus()
      .then(next => { setStatus(next); return next })
      .catch(() => {
        setStatus(null)
        setNotice({ tone: 'error', text: 'Could not load Google Calendar status. Has migration 008 been run?' })
        return null
      })
  ), [])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => {
    if (!waiting) return undefined
    let polls = 0
    async function check() {
      const next = await refresh()
      if (next?.connected) {
        setWaiting(false)
        setNotice({ tone: 'ok', text: next.lastMessage ?? 'Connected to Google Calendar.' })
      } else if (++polls >= GOOGLE_POLL_LIMIT) {
        setWaiting(false)
      }
    }
    const id = setInterval(check, GOOGLE_POLL_MS)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', check)
    }
  }, [waiting, refresh])

  async function connect() {
    setBusy(true)
    setNotice(null)
    const result = await startGoogleConnect()
    setBusy(false)
    if (!result.ok) {
      setNotice({ tone: 'error', text: result.message })
      return
    }
    setWaiting(true)
  }

  async function runSync() {
    setBusy(true)
    setNotice(null)
    const result = await syncGoogleCalendarNow()
    setNotice({ tone: result?.ok ? 'ok' : 'error', text: result?.message ?? 'Sync finished.' })
    await refresh()
    setBusy(false)
  }

  async function disconnect() {
    setBusy(true)
    setNotice(null)
    const result = await disconnectGoogleCalendar()
    setNotice({ tone: result?.ok ? 'ok' : 'error', text: result?.message ?? 'Disconnected.' })
    await refresh()
    setBusy(false)
  }

  const connected = !!status?.connected

  return (
    <SettingsSection
      title="Google Calendar"
      description="Show your assignments in a separate JARVIS calendar in Google. JARVIS can only manage that calendar, never your other events."
    >
      {connected ? (
        <SettingsRow
          label="JARVIS calendar"
          description={`${formatSyncedAt(status.lastSyncedAt)}${status.lastMessage ? ` · ${status.lastMessage}` : ''}`}
        >
          <div className="notif-granted-controls">
            {status.lastStatus === 'error'
              ? <span className="notif-status-tag notif-status-tag--error">Error</span>
              : <span className="notif-status-tag notif-status-tag--ok">Connected</span>}
            <button className="btn-notif-test" onClick={runSync} disabled={busy}>
              {busy ? 'Working…' : 'Sync now'}
            </button>
            <button
              className="btn-notif-test"
              onClick={disconnect}
              disabled={busy}
              title="Removes the JARVIS calendar from Google. Your assignments stay in JARVIS."
            >
              Disconnect
            </button>
          </div>
        </SettingsRow>
      ) : status !== undefined && (
        <SettingsRow
          label="Not connected"
          description={waiting
            ? 'Finish signing in on the Google page that opened, then come back here.'
            : (status?.lastStatus === 'error' && status.lastMessage) || 'Each assignment appears as an all-day event on its due date.'}
        >
          {/* Stays clickable while waiting: closing Google's page doesn't lock it. */}
          <button className="btn-notif-request" onClick={connect} disabled={busy}>
            {busy ? 'Opening…' : waiting ? 'Open Google again' : 'Connect'}
          </button>
        </SettingsRow>
      )}

      {notice && (
        <p className={`notif-hint bs-notice bs-notice--${notice.tone}`} role="status">{notice.text}</p>
      )}
    </SettingsSection>
  )
}

function SettingsView({ settings, updateSettings, pushStatus, courses = [], onBrightspaceSynced, blocker, onBlockerChange }) {
  function reset() {
    // Course colors, hidden courses and no-class days are kept: they're data, not a preference.
    updateSettings({
      ...DEFAULT_SETTINGS,
      courseColors: settings.courseColors,
      hiddenCourses: settings.hiddenCourses,
      classBreaks: settings.classBreaks,
    })
  }

  return (
    <div className="settings-view">
      <SettingsSection
        title="Assignments"
        description="Defaults applied when creating new assignments."
      >
        <SettingsRow
          label="Default Priority"
          description="The priority pre-selected when adding a new assignment."
        >
          <SegmentedControl
            options={PRIORITY_OPTIONS}
            value={settings.defaultPriority}
            onChange={val => updateSettings({ defaultPriority: val })}
            variant
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Dashboard"
        description="Controls what appears on the main dashboard."
      >
        <SettingsRow
          label="Show Completed Count"
          description="Display the count of completed assignments in the summary row."
        >
          <Toggle
            value={settings.showCompletedOnDashboard}
            onChange={val => updateSettings({ showCompletedOnDashboard: val })}
          />
        </SettingsRow>

        <SettingsRow
          label="Overdue Reminders"
          description="How overdue assignments are surfaced on the dashboard."
        >
          <SegmentedControl
            options={REMINDER_OPTIONS}
            value={settings.overdueReminder}
            onChange={val => updateSettings({ overdueReminder: val })}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="Notifications"
        description="Control how JARVIS alerts you about deadlines."
      >
        <DesktopNotifSection settings={settings} updateSettings={updateSettings} pushStatus={pushStatus} />
      </SettingsSection>

      {isDesktopApp ? <StartWithWindowsSection /> : <InstallAppSection />}
      <AppBlockingSection blocker={blocker} onChange={onBlockerChange} />

      <CourseColorsSection
        courses={courses}
        courseColors={settings.courseColors}
        updateSettings={updateSettings}
      />

      <HiddenCoursesSection hiddenCourses={settings.hiddenCourses} updateSettings={updateSettings} />

      <BrightspaceSection onSynced={onBrightspaceSynced} />

      <GoogleCalendarSection />

      <SettingsSection
        title="Data"
        description="Manage stored preferences."
      >
        <SettingsRow
          label="Reset to Defaults"
          description="Restore all settings to their original values. Assignment data is not affected."
        >
          <button className="btn-settings-reset" onClick={reset}>
            Reset Settings
          </button>
        </SettingsRow>
      </SettingsSection>

      <p className="settings-footer">
        Settings are saved automatically to your account and synced across devices.
        Assignment data is stored separately.
        <br />
        {isDesktopApp ? 'Desktop app' : 'Web version'} · built {BUILD_LABEL}
      </p>
    </div>
  )
}

export default SettingsView
