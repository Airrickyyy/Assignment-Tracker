import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from './lib/supabaseClient'
import { PAUSED_EVENT } from './lib/requestGuard'
import { withoutHiddenCourses } from '../supabase/functions/_shared/hiddenCourses.js'
import Shell from './components/layout/Shell'
import AuthScreen from './components/auth/AuthScreen'
import Dashboard from './components/dashboard/Dashboard'
import AssignmentsView from './components/assignments/AssignmentsView'
import CalendarView from './components/calendar/CalendarView'
import ScheduleView from './components/schedule/ScheduleView'
import LearningView from './components/learning/LearningView'
import SettingsView from './components/settings/SettingsView'
import ProgressView from './components/progress/ProgressView'
import MigrationBanner from './components/migration/MigrationBanner'
import QuickPanelOverlay from './components/quickpanel/QuickPanelOverlay'
import './components/migration/MigrationBanner.css'
import {
  fetchAssignments,
  insertAssignment,
  updateAssignment as repoUpdateAssignment,
  deleteAssignment as repoDeleteAssignment,
  bulkInsertAssignments,
} from './lib/assignmentsRepo'
import { deriveReminders } from './lib/notifications'
import { effectiveStatus, withEffectiveStatus } from './lib/assignmentStatus'
import { useFocusTimer } from './lib/useFocusTimer'
import { BREAK_MIN, STOPWATCH_MAX_HOURS, elapsedMs, loadTimer } from './lib/focusTimer'
import { DISTRACTION_EVENT, pickQuote, setDistractionWatch } from './lib/distractionGuard'
import DistractionQuote from './components/focus/DistractionQuote'
import { fetchFocusSessions, flushFocusSessions, logFocusSession } from './lib/focusRepo'
import { localDateStr, shiftDays } from './lib/quickPanel'
import { useDesktopNotifications } from './lib/useDesktopNotifications'
import { usePushSubscription } from './lib/usePushSubscription'
import { disablePush } from './lib/pushSubscription'
import { isDesktopApp } from './lib/platform'
import { showNotification } from './lib/notify'
import { onDesktopEvent, showMainWindow, toggleQuickPanelWindow } from './lib/desktop'
import { CourseColorsProvider, ensureCourseColors, listCourses } from './lib/courseColors'
import { fetchPreferences, upsertPreferences } from './lib/preferencesRepo'
import { requestGoogleCalendarSync } from './lib/googleCalendarRepo'
import { loadAssignments, loadSettings, saveSettings, DEFAULT_SETTINGS } from './lib/storage'
import { deleteLearningItem, fetchLearningItems, insertLearningItem, setLearningItemDone } from './lib/learningRepo'
import { learningStatus, shiftWeeks, weekStartOf } from './lib/learningList'
import { UNSUPPORTED, getBlockerStatus, setBlockRequested } from './lib/appBlocker'
import {
  deleteClassMeeting, fetchClassMeetings, insertClassMeetings, setTermForAllClasses, updateClassMeeting,
} from './lib/scheduleRepo'

/** Status to store for `assignment` (due date + optional time) given its current one. */
function deriveStatus(assignment, currentStatus) {
  return effectiveStatus({ ...assignment, status: currentStatus })
}

const FOCUS_REFETCH_MS = 30_000

const VIEWS = ['dashboard', 'assignments', 'calendar', 'schedule', 'learning', 'progress', 'settings']

// A background push notification opens JARVIS at /?view=<name>.
// Read it once, then strip it so a refresh doesn't keep forcing that view.
function initialView() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view')
  if (!view) return 'dashboard'
  params.delete('view')
  const query = params.toString()
  window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash)
  return VIEWS.includes(view) ? view : 'dashboard'
}

function App() {
  // ── Auth state ───────────────────────────────────────────────────────────
  // undefined = still resolving, null = signed out, object = signed in
  const [session,    setSession]    = useState(undefined)
  const [isRecovery, setIsRecovery] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session ?? null)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecovery(true)
      } else if (event === 'USER_UPDATED' || event === 'SIGNED_OUT') {
        setIsRecovery(false)
      }
      setSession(session ?? null)
    })

    return () => subscription.unsubscribe()
  }, [])

  async function signOut() {
    // End any running focus session while it can still be saved to this account.
    focus.stop()
    // Drop this browser's push subscription while the session can still
    // authorise the delete, so the next account here doesn't get our pushes.
    try {
      await disablePush()
    } catch (err) {
      console.warn('JARVIS: could not remove push subscription —', err?.message ?? err)
    }
    supabase.auth.signOut()
  }

  // ── Planner state ────────────────────────────────────────────────────────
  const [activeView,        setActiveView]        = useState(initialView)
  const [assignments,       setAssignments]       = useState([])
  const [assignmentsFilter, setAssignmentsFilter] = useState('pending')
  const [assignmentsLoading,  setAssignmentsLoading] = useState(false)
  const [assignmentsLoaded,   setAssignmentsLoaded]  = useState(false)
  const [assignmentsError,    setAssignmentsError]   = useState(null)
  const [crudError,          setCrudError]           = useState(null)
  const [settingsError,      setSettingsError]       = useState(null)
  // Set when the request circuit breaker trips (lib/requestGuard.js).
  const [requestsPaused,     setRequestsPaused]      = useState(null)
  const [settings,          setSettings]          = useState(() => loadSettings())
  // Latest settings, readable synchronously in updateSettings.
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  // Cloud preferences have loaded for this user id (gates course color auto-assign).
  const [prefsLoadedFor,    setPrefsLoadedFor]    = useState(null)

  // ── Migration state ──────────────────────────────────────────────────────
  const [localAssignments,    setLocalAssignments]    = useState([])
  const [migrationPending,    setMigrationPending]    = useState(false)
  const [migrationInProgress, setMigrationInProgress] = useState(false)
  const [migrationError,      setMigrationError]      = useState(null)

  useEffect(() => { saveSettings(settings) }, [settings])

  // ── Derived state ────────────────────────────────────────────────────────
  const sessionUserId = session?.user?.id ?? null

  // notifTick increments every 5 minutes so reminders recompute at time boundaries
  const [notifTick, setNotifTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setNotifTick(t => t + 1), 5 * 60 * 1000)
    return () => clearInterval(id)
  }, [])

  // Courses turned off in Settings are left out of every view and reminder.
  const hiddenCourses = settings.hiddenCourses
  const shownAssignments = useMemo(() => withoutHiddenCourses(assignments, hiddenCourses), [assignments, hiddenCourses])
  const reminders = useMemo(() => deriveReminders(shownAssignments), [shownAssignments, notifTick])

  // What views display: stored status corrected for dates that have since
  // passed (the DB value only updates on create/edit). notifTick re-derives
  // it across midnight.
  const viewAssignments = useMemo(() => withEffectiveStatus(shownAssignments), [shownAssignments, notifTick])

  useEffect(() => {
    if (!sessionUserId) {
      setAssignments([])
      setAssignmentsLoading(false)
      setAssignmentsLoaded(false)
      setAssignmentsError(null)
      setMigrationPending(false)
      // desktopNotificationsEnabled is a browser-level preference — it must
      // survive sign-out/sign-in and page refreshes. Preserve it when resetting
      // the rest of settings to defaults. (The sign-out branch runs on every
      // initial mount while session is undefined, which would otherwise write
      // desktopNotificationsEnabled:false to localStorage on every page load.)
      setSettings(prev => ({ ...DEFAULT_SETTINGS, desktopNotificationsEnabled: prev.desktopNotificationsEnabled }))
      setSettingsError(null)
      return
    }

    let cancelled = false
    setAssignmentsLoading(true)
    setAssignmentsError(null)
    setCrudError(null)

    fetchAssignments()
      .then(rows => {
        if (cancelled) return
        setAssignments(rows)
        setAssignmentsLoading(false)
        setAssignmentsLoaded(true)

        // Migration detection: only prompt once per user account.
        // Check the raw key first so we don't trigger on the sampleData fallback.
        const marker = localStorage.getItem(`jarvis_migrated_${sessionUserId}`)
        if (!marker) {
          const rawLocal = localStorage.getItem('jarvis_assignments')
          if (rawLocal) {
            const local = loadAssignments()
            // The old app auto-saved sampleAssignments (IDs 1–9) on first load.
            // Filter those out so we don't migrate placeholder data.
            // Real user assignments used Date.now() (13-digit) or UUIDs.
            const userLocal = local.filter(
              a => !(typeof a.id === 'number' && a.id >= 1 && a.id <= 9)
            )
            if (userLocal.length > 0) {
              setLocalAssignments(userLocal)
              setMigrationPending(true)
            } else {
              localStorage.setItem(`jarvis_migrated_${sessionUserId}`, '1')
            }
          } else {
            localStorage.setItem(`jarvis_migrated_${sessionUserId}`, '1')
          }
        }
      })
      .catch(err => {
        if (cancelled) return
        setAssignmentsError(err.message)
        setAssignmentsLoading(false)
      })

    return () => { cancelled = true }
  }, [sessionUserId])

  // ── Cloud preferences fetch on sign-in ──────────────────────────────────
  useEffect(() => {
    if (!sessionUserId) return
    let cancelled = false
    setSettingsError(null)
    fetchPreferences()
      .then(prefs => {
        if (cancelled) return
        setPrefsLoadedFor(sessionUserId)
        if (prefs) {
          setSettings(prev => ({ ...prev, ...prefs }))
        } else {
          // New account — seed cloud row with defaults; don't change UI state.
          upsertPreferences(sessionUserId, DEFAULT_SETTINGS).catch(() => {})
        }
      })
      .catch(err => {
        if (cancelled) return
        setSettingsError(`Could not load preferences: ${err.message}`)
      })
    return () => { cancelled = true }
  }, [sessionUserId])

  // ── Course colors ────────────────────────────────────────────────────────
  // Give each new course the next free palette slot and save it, so its color
  // stays put. Waits for cloud preferences so saved colors aren't overwritten.
  useEffect(() => {
    if (!sessionUserId || prefsLoadedFor !== sessionUserId || !assignmentsLoaded) return
    const next = ensureCourseColors(settings.courseColors, listCourses(assignments))
    if (next !== settings.courseColors) updateSettings({ courseColors: next })
  }, [sessionUserId, prefsLoadedFor, assignmentsLoaded, assignments, settings.courseColors])

  // ── Migration handlers ───────────────────────────────────────────────────
  async function handleMigrateLocal() {
    setMigrationInProgress(true)
    setMigrationError(null)
    try {
      await bulkInsertAssignments(sessionUserId, localAssignments)
    } catch (err) {
      setMigrationError(err.message)
      setMigrationInProgress(false)
      return
    }
    // Insert confirmed — close the banner and mark complete before anything else.
    // This must happen before the refetch so a refetch failure cannot leave the
    // banner open with a Retry button that would re-run the insert.
    localStorage.setItem(`jarvis_migrated_${sessionUserId}`, '1')
    setMigrationPending(false)
    setLocalAssignments([])
    setMigrationInProgress(false)
    // Best-effort refetch to show the newly migrated assignments immediately.
    try {
      const fresh = await fetchAssignments()
      setAssignments(fresh)
    } catch {
      // Ignore — migration already succeeded. Data will appear on next sign-in.
    }
  }

  function handleDismissMigration() {
    localStorage.setItem(`jarvis_migrated_${sessionUserId}`, '1')
    setMigrationPending(false)
    setLocalAssignments([])
    setMigrationError(null)
  }

  async function updateSettings(patch) {
    // Nothing changed: skip the state update and the cloud save. Guards against
    // effects that re-save the same value in a loop (course colors, Oct 2026).
    const current = settingsRef.current
    if (Object.keys(patch).every(k => JSON.stringify(patch[k]) === JSON.stringify(current[k]))) return
    // Don't read the merged value out of a setSettings updater: React may defer
    // it (e.g. when called from an effect), leaving it undefined here.
    const next = { ...settingsRef.current, ...patch }
    settingsRef.current = next
    setSettings(prev => ({ ...prev, ...patch }))
    if (!sessionUserId) return
    try {
      await upsertPreferences(sessionUserId, next)
      setSettingsError(null)
    } catch (err) {
      setSettingsError(`Could not save preferences: ${err.message}`)
    }
  }

  // ── CRUD handlers (server-confirmed, no optimistic updates) ─────────────
  async function toggleAssignment(id) {
    setCrudError(null)
    const existing = assignments.find(a => a.id === id)
    if (!existing) return
    const newStatus = existing.status === 'completed'
      ? deriveStatus(existing, 'pending')
      : 'completed'
    try {
      const updated = await repoUpdateAssignment(id, { ...existing, status: newStatus })
      setAssignments(prev => prev.map(a => a.id === id ? updated : a))
    } catch (err) {
      setCrudError(err.message)
    }
  }

  async function addAssignment(data) {
    setCrudError(null)
    const status = deriveStatus(data, 'pending')
    try {
      const created = await insertAssignment(sessionUserId, { ...data, status })
      setAssignments(prev => [created, ...prev])
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  async function updateAssignment(id, data) {
    setCrudError(null)
    const existing = assignments.find(a => a.id === id)
    const status = deriveStatus(data, existing?.status ?? 'pending')
    try {
      const updated = await repoUpdateAssignment(id, { ...data, status })
      setAssignments(prev => prev.map(a => a.id === id ? updated : a))
    } catch (err) {
      setCrudError(err.message)
    }
  }

  async function deleteAssignment(id) {
    setCrudError(null)
    try {
      await repoDeleteAssignment(id)
      setAssignments(prev => prev.filter(a => a.id !== id))
    } catch (err) {
      setCrudError(err.message)
    }
  }

  // ── Class schedule (migration 009) ───────────────────────────────────────
  const [classMeetings,        setClassMeetings]        = useState([])
  const [classMeetingsLoading, setClassMeetingsLoading] = useState(false)
  const shownMeetings = useMemo(() => withoutHiddenCourses(classMeetings, hiddenCourses), [classMeetings, hiddenCourses])

  useEffect(() => {
    if (!sessionUserId) { setClassMeetings([]); return }
    let cancelled = false
    setClassMeetingsLoading(true)
    fetchClassMeetings()
      .then(list => { if (!cancelled) setClassMeetings(list) })
      .catch(err => { if (!cancelled) setCrudError(`Could not load your class schedule: ${err.message}`) })
      .finally(() => { if (!cancelled) setClassMeetingsLoading(false) })
    return () => { cancelled = true }
  }, [sessionUserId])

  // Each returns true on success so the class dialog knows whether to close.
  async function addClass({ weekdays, ...fields }) {
    setCrudError(null)
    try {
      const added = await insertClassMeetings(sessionUserId, weekdays.map(weekday => ({ ...fields, weekday })))
      setClassMeetings(prev => [...prev, ...added])
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  async function updateClass(id, { weekdays, ...fields }) {
    setCrudError(null)
    try {
      const saved = await updateClassMeeting(id, { ...fields, weekday: weekdays[0] })
      setClassMeetings(prev => prev.map(m => (m.id === id ? saved : m)))
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  async function importClasses(meetings) {
    setCrudError(null)
    try {
      const added = await insertClassMeetings(sessionUserId, meetings)
      setClassMeetings(prev => [...prev, ...added])
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  // Same term dates on every class (one request).
  async function setTermForAll(startsOn, endsOn) {
    setCrudError(null)
    try {
      const saved = await setTermForAllClasses(startsOn, endsOn)
      setClassMeetings(saved)
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  // ── Weekly learning list (migration 014) ─────────────────────────────
  const [learningItems,        setLearningItems]        = useState([])
  const [learningItemsLoading, setLearningItemsLoading] = useState(false)
  // User id whose items have loaded: blocking decisions wait for real data
  // (a sign-out or failed load never unblocks).
  const [learningLoadedFor,    setLearningLoadedFor]    = useState(null)
  const shownLearningItems = useMemo(() => withoutHiddenCourses(learningItems, hiddenCourses), [learningItems, hiddenCourses])

  useEffect(() => {
    if (!sessionUserId) { setLearningItems([]); return }
    let cancelled = false
    setLearningItemsLoading(true)
    // Unfinished items from any week + the last 8 weeks of finished ones. One request.
    fetchLearningItems(shiftWeeks(weekStartOf(new Date()), -8))
      .then(list => { if (!cancelled) { setLearningItems(list); setLearningLoadedFor(sessionUserId) } })
      .catch(err => { if (!cancelled) setCrudError(`Could not load your learning list: ${err.message}`) })
      .finally(() => { if (!cancelled) setLearningItemsLoading(false) })
    return () => { cancelled = true }
  }, [sessionUserId])

  async function addLearningItem(item) {
    setCrudError(null)
    try {
      const added = await insertLearningItem(sessionUserId, item)
      setLearningItems(prev => [...prev, added])
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  async function toggleLearningItem(id, done) {
    setCrudError(null)
    try {
      const saved = await setLearningItemDone(id, done)
      setLearningItems(prev => prev.map(i => (i.id === id ? saved : i)))
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  async function removeLearningItem(id) {
    setCrudError(null)
    try {
      await deleteLearningItem(id)
      setLearningItems(prev => prev.filter(i => i.id !== id))
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  // ── Instagram/YouTube blocking (desktop, Windows) ──────────────────────
  // Unfinished items from a past week → ask the local blocker to block;
  // finishing them → unblock. Uses all items (turning a course off doesn't
  // unblock). notifTick re-checks every 5 min, so a new week's block starts
  // within 5 min of Monday 12:00 AM. Local file only — no Supabase requests.
  const [blockerStatus, setBlockerStatus] = useState(UNSUPPORTED)
  useEffect(() => {
    getBlockerStatus().then(setBlockerStatus).catch(() => {})
  }, [])
  const shouldBlock = useMemo(
    () => learningStatus(learningItems, new Date()).wouldBlock,
    [learningItems, notifTick],
  )
  useEffect(() => {
    if (!blockerStatus.installed || !sessionUserId || learningLoadedFor !== sessionUserId) return
    setBlockRequested(shouldBlock).then(setBlockerStatus).catch(() => {})
  }, [shouldBlock, blockerStatus.installed, sessionUserId, learningLoadedFor])

  // No-class days live in preferences (saved only when the user changes them).
  const classBreaks = settings.classBreaks ?? []
  function setClassBreaks(next) {
    updateSettings({ classBreaks: next })
  }

  async function deleteClass(id) {
    setCrudError(null)
    try {
      await deleteClassMeeting(id)
      setClassMeetings(prev => prev.filter(m => m.id !== id))
      return true
    } catch (err) {
      setCrudError(err.message)
      return false
    }
  }

  // ── Desktop notifications ────────────────────────────────────────────────
  useDesktopNotifications({
    reminders,
    enabled: settings.desktopNotificationsEnabled,
    sessionUserId,
    assignmentsLoaded,
    onNavigate: setActiveView,
  })

  // ── Background push reminders (Phase 3C) ─────────────────────────────────
  const pushStatus = usePushSubscription({
    enabled: settings.desktopNotificationsEnabled,
    sessionUserId,
  })

  // Clicking a push notification while JARVIS is already open focuses this
  // tab and the service worker asks us to switch views.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    function onMessage(event) {
      if (event.data?.type === 'jarvis:navigate' && VIEWS.includes(event.data.view)) {
        setActiveView(event.data.view)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [])

  // ── Focus timer + study tracking (Phases 5C / 5D) ────────────────────────
  // Last 35 days of focus sessions: today's total for the Quick Panel and the
  // Progress view's charts.
  const [focusSessions, setFocusSessions] = useState([])
  const [focusError, setFocusError] = useState(null)
  const refreshFocusSessions = useCallback(() => {
    if (!sessionUserId) return
    const since = new Date(shiftDays(localDateStr(new Date()), -34) + 'T00:00:00').toISOString()
    fetchFocusSessions(since)
      .then(list => { setFocusSessions(list); setFocusError(null) })
      .catch(err => setFocusError(err.message))
  }, [sessionUserId])

  useEffect(() => {
    if (!sessionUserId) { setFocusSessions([]); return }
    // Save anything queued while offline, then load.
    flushFocusSessions(sessionUserId).catch(() => {}).finally(refreshFocusSessions)
  }, [sessionUserId, refreshFocusSessions])

  const notificationsOn = settings.desktopNotificationsEnabled
  const focus = useFocusTimer({
    handleCompletion: Boolean(sessionUserId),
    logSession: record => {
      if (!sessionUserId) return
      logFocusSession(sessionUserId, record).catch(() => {}).finally(refreshFocusSessions)
    },
    onPhaseEnd: ({ phase }) => {
      if (!notificationsOn) return
      if (phase === 'stopwatch') {
        showNotification('Stopwatch stopped', {
          body: `It ran for ${STOPWATCH_MAX_HOURS} hours, so JARVIS stopped and saved it.`,
          tag: 'jarvis-focus',
        })
        return
      }
      showNotification(phase === 'focus' ? 'Focus session complete' : 'Break over', {
        body: phase === 'focus'
          ? `Nice work. Take a ${BREAK_MIN}-minute break.`
          : 'Ready for another focus session?',
        tag: 'jarvis-focus',
      })
    },
  })

  // Instagram during focus (desktop app): the shell watches the window in front
  // only while a focus timer/stopwatch is running (local, no Supabase). On a
  // hit: stop + log the session, bring JARVIS forward with a quote, and toast
  // the quote too (Windows may refuse to bring a background app to the front).
  const [distraction, setDistraction] = useState(null)
  const focusRunning = focus.timer?.phase === 'focus' && focus.timer.status === 'running'
  useEffect(() => {
    if (!isDesktopApp) return
    setDistractionWatch(focusRunning && Boolean(sessionUserId)).catch(() => {})
  }, [focusRunning, sessionUserId])
  useEffect(() => () => { setDistractionWatch(false).catch(() => {}) }, [])

  const stopFocus = focus.stop
  useEffect(() => onDesktopEvent(DISTRACTION_EVENT, () => {
    const current = loadTimer()
    if (current?.phase !== 'focus') return
    const quote = pickQuote()
    setDistraction({
      quote,
      focusedMs: elapsedMs(current, Date.now()),
      restart: {
        stopwatch: Boolean(current.stopwatch),
        minutes: Math.round(current.plannedMs / 60_000),
        assignment: current.assignmentId
          ? { id: current.assignmentId, title: current.label, course: current.course }
          : null,
      },
    })
    stopFocus()
    showMainWindow()
    showNotification('Instagram? Focus stopped.', { body: `“${quote.text}” — ${quote.author}`, tag: 'jarvis-focus' })
  }), [stopFocus])

  // Re-check the logged totals when another window (desktop Quick Panel)
  // finishes or stops a session.
  useEffect(() => {
    if (!focus.timer) refreshFocusSessions()
  }, [focus.timer, refreshFocusSessions])

  const focusToday = useMemo(() => {
    const today = localDateStr(new Date())
    const todays = focusSessions.filter(s => localDateStr(new Date(s.startedAt)) === today)
    return { seconds: todays.reduce((sum, s) => sum + s.durationSeconds, 0), sessions: todays.length }
  }, [focusSessions, notifTick])

  // ── Quick Panel (Phase 5A) ───────────────────────────────────────────────
  const [quickPanelOpen, setQuickPanelOpen] = useState(false)
  const closeQuickPanel = useCallback(() => setQuickPanelOpen(false), [])
  const signedIn = Boolean(session) && !isRecovery

  // In the desktop app the panel is its own always-on-top window (Phase 5B);
  // in a browser it's an overlay inside this page.
  const openQuickPanel = useCallback(() => {
    if (isDesktopApp) toggleQuickPanelWindow()
    else setQuickPanelOpen(open => !open)
  }, [])

  // Ctrl+Space toggles the panel from anywhere in the app. On desktop the
  // shell also registers it system-wide; this is the fallback if that failed.
  useEffect(() => {
    if (!signedIn) {
      setQuickPanelOpen(false)
      return
    }
    function onKeyDown(e) {
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.code === 'Space') {
        e.preventDefault()
        openQuickPanel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [signedIn, openQuickPanel])

  // Desktop: the panel window asks to show a view here ("Open in Assignments").
  useEffect(() => onDesktopEvent('jarvis:navigate', view => {
    if (VIEWS.includes(view)) setActiveView(view)
  }), [])

  // Desktop: pick up changes made in the Quick Panel window when this window
  // regains focus. At most every 30 s: the app runs all day in the tray and
  // each refetch downloads every assignment.
  useEffect(() => {
    if (!isDesktopApp || !sessionUserId) return
    let lastFetch = 0
    function onFocus() {
      if (Date.now() - lastFetch < FOCUS_REFETCH_MS) return
      lastFetch = Date.now()
      fetchAssignments().then(setAssignments).catch(() => {})
      // Items checked off on another device or the web version (blocking
      // depends on them). Same 30 s throttle: at most one extra request.
      fetchLearningItems(shiftWeeks(weekStartOf(new Date()), -8)).then(setLearningItems).catch(() => {})
      getBlockerStatus().then(setBlockerStatus).catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [sessionUserId])

  useEffect(() => {
    function onPaused(e) { setRequestsPaused(e.detail.until) }
    window.addEventListener(PAUSED_EVENT, onPaused)
    return () => window.removeEventListener(PAUSED_EVENT, onPaused)
  }, [])

  // ── Routing ──────────────────────────────────────────────────────────────
  if (session === undefined) return null
  if (!session || isRecovery) return <AuthScreen isRecovery={isRecovery} />

  const banner = requestsPaused ? (
    <div className="crud-error-banner" role="alert">
      <span className="crud-error-banner-msg">
        JARVIS sent unusually many requests and stopped contacting the server{' '}
        {requestsPaused === Infinity ? 'until you restart the app' : 'for 10 minutes'} to protect your Supabase quota.
        Changes may not save until then. If this keeps happening, tell Claude.
      </span>
      <button className="btn-banner-close" onClick={() => setRequestsPaused(null)} aria-label="Dismiss warning">×</button>
    </div>
  ) : migrationPending ? (
    <MigrationBanner
      count={localAssignments.length}
      inProgress={migrationInProgress}
      error={migrationError}
      onImport={handleMigrateLocal}
      onDismiss={handleDismissMigration}
    />
  ) : assignmentsError ? (
    <div className="crud-error-banner" role="alert">
      <span className="crud-error-banner-msg">Could not load assignments: {assignmentsError}</span>
      <button className="btn-banner-close" onClick={() => setAssignmentsError(null)} aria-label="Dismiss error">×</button>
    </div>
  ) : settingsError ? (
    <div className="crud-error-banner" role="alert">
      <span className="crud-error-banner-msg">{settingsError}</span>
      <button className="btn-banner-close" onClick={() => setSettingsError(null)} aria-label="Dismiss error">×</button>
    </div>
  ) : crudError ? (
    <div className="crud-error-banner" role="alert">
      <span className="crud-error-banner-msg">{crudError}</span>
      <button className="btn-banner-close" onClick={() => setCrudError(null)} aria-label="Dismiss error">×</button>
    </div>
  ) : null

  // Links into Assignments can pick its tab ('overdue', 'pending', …);
  // without one it opens on Upcoming.
  function navigate(view, filter) {
    setActiveView(view)
    if (view === 'assignments') setAssignmentsFilter(filter ?? 'pending')
  }

  const views = {
    dashboard: (
      <Dashboard
        assignments={viewAssignments}
        classMeetings={shownMeetings}
        classBreaks={classBreaks}
        toggleAssignment={toggleAssignment}
        settings={settings}
        onNavigate={navigate}
      />
    ),
    assignments: (
      <AssignmentsView
        assignments={viewAssignments}
        assignmentsLoading={assignmentsLoading}
        toggleAssignment={toggleAssignment}
        addAssignment={addAssignment}
        updateAssignment={updateAssignment}
        deleteAssignment={deleteAssignment}
        settings={settings}
        filter={assignmentsFilter}
        onFilterChange={setAssignmentsFilter}
      />
    ),
    calendar: <CalendarView assignments={viewAssignments} classMeetings={shownMeetings} classBreaks={classBreaks} />,
    schedule: (
      <ScheduleView
        meetings={shownMeetings}
        loading={classMeetingsLoading}
        courses={listCourses([...assignments, ...classMeetings])}
        onAdd={addClass}
        onUpdate={updateClass}
        onDelete={deleteClass}
        onImport={importClasses}
        onSetTerm={setTermForAll}
        breaks={classBreaks}
        onChangeBreaks={setClassBreaks}
      />
    ),
    learning: (
      <LearningView
        items={shownLearningItems}
        loading={learningItemsLoading}
        courses={listCourses([...assignments, ...classMeetings])}
        onAdd={addLearningItem}
        onToggle={toggleLearningItem}
        onDelete={removeLearningItem}
        blocker={blockerStatus}
      />
    ),
    progress: <ProgressView focusSessions={focusSessions} assignments={viewAssignments} error={focusError} />,
    settings: (
      <SettingsView
        settings={settings}
        updateSettings={updateSettings}
        pushStatus={pushStatus}
        courses={listCourses(assignments)}
        blocker={blockerStatus}
        onBlockerChange={setBlockerStatus}
        onBrightspaceSynced={() => {
          fetchAssignments().then(setAssignments).catch(() => {})
          requestGoogleCalendarSync()
        }}
      />
    ),
  }

  return (
    <CourseColorsProvider value={settings.courseColors}>
      <Shell
        activeView={activeView}
        setActiveView={setActiveView}
        onSignOut={signOut}
        banner={banner}
        reminders={reminders}
        onNavigate={navigate}
        onOpenQuickPanel={openQuickPanel}
      >
        {views[activeView]}
      </Shell>
      <QuickPanelOverlay
        open={quickPanelOpen}
        onClose={closeQuickPanel}
        assignments={viewAssignments}
        loading={assignmentsLoading}
        defaultPriority={settings.defaultPriority}
        onToggle={toggleAssignment}
        onAdd={addAssignment}
        onNavigate={setActiveView}
        focus={focus}
        focusToday={focusToday}
        initialTab={focus.timer ? 'focus' : 'today'}
        classMeetings={shownMeetings}
        classBreaks={classBreaks}
      />
      {distraction && (
        <DistractionQuote
          quote={distraction.quote}
          focusedMs={distraction.focusedMs}
          onRestart={() => { focus.start(distraction.restart); setDistraction(null) }}
          onClose={() => setDistraction(null)}
        />
      )}
    </CourseColorsProvider>
  )
}

export default App
