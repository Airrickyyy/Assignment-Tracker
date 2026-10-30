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
import './SettingsView.css'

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
    if (!supported || Notification.permission !== 'granted') return
    try {
      const n = new Notification('JARVIS Test', {
        body: 'Desktop notifications are working.',
        icon: '/favicon.svg',
        tag: 'jarvis-test',
      })
      setTimeout(() => n.close(), 4000)
    } catch {
      // restricted context
    }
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

function SettingsView({ settings, updateSettings, pushStatus, courses = [], onBrightspaceSynced }) {
  function reset() {
    // Course colors are kept: they're tied to courses, not a preference.
    updateSettings({ ...DEFAULT_SETTINGS, courseColors: settings.courseColors })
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

      <CourseColorsSection
        courses={courses}
        courseColors={settings.courseColors}
        updateSettings={updateSettings}
      />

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
      </p>
    </div>
  )
}

export default SettingsView
