import { useId, useMemo, useRef, useState } from 'react'
import { buildQuickPanelData, dueLabel, shiftDays } from '../../lib/quickPanel'
import { extractPriorityFlag, parseQuickAdd } from '../../lib/quickAddParser'
import { BREAK_MIN, FOCUS_PRESETS_MIN, formatClock } from '../../lib/focusTimer'
import { isDesktopApp } from '../../lib/platform'

const STOPWATCH = 'stopwatch'
import { formatTime, kindLabel, nowAndNext } from '../../lib/classSchedule'
import { isPastDue } from '../../lib/dueTime'
import './QuickPanel.css'
import { CourseSwatch, listCourses } from '../../lib/courseColors'

// Host-agnostic: no overlay, routing or window assumptions. The web app wraps
// it in QuickPanelOverlay; the Phase 5B desktop app will host it in its own
// window and pass the same props.

const TABS = [
  { id: 'today',    label: 'Today'     },
  { id: 'upcoming', label: 'Upcoming'  },
  { id: 'focus',    label: 'Focus'     },
  { id: 'stats',    label: 'Stats'     },
  { id: 'add',      label: 'Quick add' },
]

const UPCOMING_LIMIT = 20

// ── Icons ─────────────────────────────────────────────────────────────────────

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M6 3.5L10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TileIcon({ name }) {
  const paths = {
    today:   <><circle cx="10" cy="10" r="6.5" /><path d="M10 6.5V10l2.5 1.5" strokeLinecap="round" /></>,
    week:    <><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.5 8.5h13M7 3v3M13 3v3" strokeLinecap="round" /></>,
    overdue: <><path d="M10 3.5l7 12.5H3z" strokeLinejoin="round" /><path d="M10 8.5v3.5M10 14v.01" strokeLinecap="round" /></>,
  }
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

// ── Building blocks ───────────────────────────────────────────────────────────

function Tile({ icon, label, value, tone = 'default', onClick }) {
  return (
    <button type="button" className={`qp-tile qp-tile--${tone}`} onClick={onClick}>
      <span className="qp-tile-icon"><TileIcon name={icon} /></span>
      <span className="qp-tile-text">
        <span className="qp-tile-label">{label}</span>
        <span className="qp-tile-value">{value}</span>
      </span>
    </button>
  )
}

function AssignmentRow({ assignment, today, now, busy, onComplete, onOpen }) {
  const overdue = isPastDue(assignment, now)
  return (
    <li className="qp-row">
      <span className={`qp-dot qp-dot--${assignment.priority}`} aria-hidden="true" />
      <span className="qp-row-main">
        <span className="qp-row-title">{assignment.title}</span>
        {assignment.course && <span className="qp-row-course"><CourseSwatch course={assignment.course} />{assignment.course}</span>}
      </span>
      <span className={`qp-row-due${overdue ? ' qp-row-due--overdue' : ''}`}>
        {dueLabel(assignment.dueDate, today, assignment.dueTime)}
      </span>
      <button
        type="button"
        className="qp-icon-btn qp-icon-btn--complete"
        onClick={() => onComplete(assignment.id)}
        disabled={busy}
        aria-label={`Mark ${assignment.title} complete`}
      >
        <CheckIcon />
      </button>
      <button
        type="button"
        className="qp-icon-btn"
        onClick={onOpen}
        aria-label={`Open ${assignment.title} in Assignments`}
      >
        <ChevronIcon />
      </button>
    </li>
  )
}

function AssignmentList({ title, tone, items, ...rowProps }) {
  if (!items.length) return null
  return (
    <section className="qp-group">
      <h3 className={`qp-group-title${tone ? ` qp-group-title--${tone}` : ''}`}>
        {title} · {items.length}
      </h3>
      <ul className="qp-list">
        {items.map(a => (
          <AssignmentRow
            key={a.id}
            assignment={a}
            busy={rowProps.busyIds.has(a.id)}
            today={rowProps.today}
            now={rowProps.now}
            onComplete={rowProps.onComplete}
            onOpen={rowProps.onOpen}
          />
        ))}
      </ul>
    </section>
  )
}

function Ring({ fraction, value, label, detail, tone = 'accent', size = 96 }) {
  const r = 34
  const circumference = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(1, fraction ?? 0))
  return (
    <figure className={`qp-ring qp-ring--${tone}`}>
      <svg viewBox="0 0 84 84" width={size} height={size} role="img" aria-label={`${label}: ${value}. ${detail}`}>
        <circle className="qp-ring-track" cx="42" cy="42" r={r} />
        <circle
          className="qp-ring-fill"
          cx="42" cy="42" r={r}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          transform="rotate(-90 42 42)"
        />
        <text className="qp-ring-value" x="42" y="47" textAnchor="middle">{value}</text>
      </svg>
      <figcaption>
        <span className="qp-ring-label">{label}</span>
        <span className="qp-ring-detail">{detail}</span>
      </figcaption>
    </figure>
  )
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

/** "Now: SYSC 2310 Lecture until 11:25 AM" / "Next: …" from the class schedule. */
function ClassLine({ meetings, breaks, now }) {
  const { current, next } = nowAndNext(meetings, now, breaks)
  if (!current && !next) return null
  const describe = m => `${m.course} ${kindLabel(m.kind)}${m.location ? ` · ${m.location}` : ''}`
  return (
    <ul className="qp-classes" aria-label="Classes">
      {current && (
        <li className="qp-class qp-class--now">
          <span className="qp-class-label">Now</span>
          <CourseSwatch course={current.course} />
          <span className="qp-class-name">{describe(current)}</span>
          <span className="qp-class-time">until {formatTime(current.endTime)}</span>
        </li>
      )}
      {next && (
        <li className="qp-class">
          <span className="qp-class-label">Next</span>
          <CourseSwatch course={next.course} />
          <span className="qp-class-name">{describe(next)}</span>
          <span className="qp-class-time">{formatTime(next.startTime)}</span>
        </li>
      )}
    </ul>
  )
}

function TodayTab({ data, listProps, onTab, classMeetings, classBreaks, now }) {
  const { dueToday, dueTomorrow, next7, overdue } = data
  const empty = !overdue.length && !dueToday.length && !dueTomorrow.length
  return (
    <>
      <ClassLine meetings={classMeetings} breaks={classBreaks} now={now} />
      <div className="qp-tiles">
        <Tile icon="today"   label="Due today"   value={dueToday.length} tone={dueToday.length ? 'warn' : 'default'} onClick={() => onTab('upcoming')} />
        <Tile icon="week"    label="Next 7 days" value={next7.length} onClick={() => onTab('upcoming')} />
        <Tile icon="overdue" label="Overdue"     value={overdue.length} tone={overdue.length ? 'danger' : 'ok'} onClick={() => onTab('stats')} />
      </div>
      {empty ? (
        <p className="qp-empty">All clear — nothing due today or tomorrow.</p>
      ) : (
        <>
          <AssignmentList title="Overdue"  tone="danger" items={overdue}     {...listProps} />
          <AssignmentList title="Today"                   items={dueToday}    {...listProps} />
          <AssignmentList title="Tomorrow"                items={dueTomorrow} {...listProps} />
        </>
      )}
    </>
  )
}

function UpcomingTab({ data, listProps, onViewAll }) {
  const shown = data.upcoming.slice(0, UPCOMING_LIMIT)
  return (
    <>
      {shown.length ? (
        <AssignmentList title="Next up" items={shown} {...listProps} />
      ) : (
        <p className="qp-empty">No upcoming assignments.</p>
      )}
      <button type="button" className="qp-link-btn" onClick={onViewAll}>
        {data.upcoming.length > UPCOMING_LIMIT
          ? `View all ${data.upcoming.length} in Assignments →`
          : 'Open Assignments →'}
      </button>
    </>
  )
}

function StatsTab({ stats }) {
  const { week, hours, onTrack } = stats
  return (
    <div className="qp-rings">
      <Ring
        label="This week"
        fraction={week.total ? week.done / week.total : 0}
        value={week.total ? `${Math.round((week.done / week.total) * 100)}%` : '—'}
        detail={week.total ? `${week.done} of ${week.total} done` : 'Nothing due this week'}
      />
      <Ring
        label="Next 7 days"
        tone="warn"
        fraction={hours.total ? hours.left / hours.total : 0}
        value={`${hours.left}h`}
        detail={hours.total ? `left of ${hours.total}h estimated` : 'No estimates yet'}
      />
      <Ring
        label="On track"
        tone={onTrack.overdue ? 'danger' : 'ok'}
        fraction={onTrack.total ? onTrack.count / onTrack.total : 1}
        value={onTrack.overdue ? `${onTrack.overdue}` : '✓'}
        detail={onTrack.overdue ? `${onTrack.overdue} overdue` : 'Nothing overdue'}
      />
    </div>
  )
}

export function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

function FocusTab({ focus, focusToday, assignments }) {
  const ids = useId()
  const { timer, remaining, elapsed } = focus
  // A preset length in minutes, or STOPWATCH (counts up, no set length).
  const [minutes, setMinutes] = useState(FOCUS_PRESETS_MIN[0])
  const stopwatch = minutes === STOPWATCH
  const [assignmentId, setAssignmentId] = useState('')
  const open = assignments.filter(a => a.status !== 'completed')

  const todayLine = focusToday && (
    <p className="qp-focus-today">
      Today: <strong>{formatDuration(focusToday.seconds)}</strong> focused · {focusToday.sessions} session{focusToday.sessions === 1 ? '' : 's'}
    </p>
  )

  if (!timer) {
    return (
      <div className="qp-focus">
        <div className="qp-field qp-field--wide">
          <label htmlFor={`${ids}-assignment`}>Working on</label>
          <select id={`${ids}-assignment`} value={assignmentId} onChange={e => setAssignmentId(e.target.value)}>
            <option value="">No specific assignment</option>
            {open.map(a => (
              <option key={a.id} value={a.id}>{a.title}{a.course ? ` · ${a.course}` : ''}</option>
            ))}
          </select>
        </div>
        <div className="qp-focus-presets" role="group" aria-label="Focus length">
          {FOCUS_PRESETS_MIN.map(m => (
            <button
              key={m} type="button"
              className={`qp-chip${minutes === m ? ' is-active' : ''}`}
              aria-pressed={minutes === m}
              onClick={() => setMinutes(m)}
            >
              {m} min
            </button>
          ))}
          <button
            type="button"
            className={`qp-chip${stopwatch ? ' is-active' : ''}`}
            aria-pressed={stopwatch}
            onClick={() => setMinutes(STOPWATCH)}
          >
            Stopwatch
          </button>
        </div>
        <button
          type="button" className="qp-add-btn qp-focus-start"
          onClick={() => focus.start({
            minutes: stopwatch ? null : minutes,
            stopwatch,
            assignment: open.find(a => String(a.id) === assignmentId) ?? null,
          })}
        >
          {stopwatch ? 'Start stopwatch' : 'Start focus'}
        </button>
        <p className="qp-focus-hint">
          {stopwatch
            ? 'Counts up until you stop it. No break afterwards.'
            : `A ${BREAK_MIN}-minute break starts automatically afterwards.`}
          {isDesktopApp && ' Opening Instagram stops it.'}
        </p>
        {todayLine}
      </div>
    )
  }

  const isBreak = timer.phase === 'break'
  const isStopwatch = Boolean(timer.stopwatch)
  const title = isBreak ? 'Break' : (timer.label || (isStopwatch ? 'Stopwatch' : 'Focus'))
  // A stopwatch's ring fills once per hour.
  return (
    <div className="qp-focus qp-focus--active">
      <Ring
        size={168}
        tone={isBreak ? 'ok' : 'accent'}
        fraction={isStopwatch ? (elapsed % 3_600_000) / 3_600_000 : remaining / timer.plannedMs}
        value={isStopwatch ? formatClock(elapsed, { roundUp: false }) : formatClock(remaining)}
        label={title}
        detail={isBreak ? 'Stretch, drink water' : (timer.course || (timer.status === 'paused' ? 'Paused' : 'Focusing'))}
      />
      <div className="qp-focus-actions">
        {timer.status === 'running'
          ? <button type="button" className="qp-chip" onClick={focus.pause}>Pause</button>
          : <button type="button" className="qp-chip is-active" onClick={focus.resume}>Resume</button>}
        <button type="button" className="qp-chip" onClick={focus.stop}>
          {isBreak ? 'Skip break' : 'Stop'}
        </button>
      </div>
      {todayLine}
    </div>
  )
}

const UNDERSTOOD_LABELS = {
  date:     v => new Date(v + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
  course:   v => v,
  priority: v => `${v} priority`,
  estimate: v => `${v}h estimate`,
  time:     v => `due ${formatTime(v)}`,
}

const FORM_FIELDS = ['title', 'course', 'dueDate', 'dueTime', 'priority', 'estimatedHours']

function QuickAddTab({ today, defaultPriority, courses, onAdd }) {
  const ids = useId()
  const lineRef = useRef(null)
  const titleRef = useRef(null)
  const defaults = () => ({
    title: '', course: '', dueDate: shiftDays(today, 1), dueTime: '', priority: defaultPriority, estimatedHours: '',
  })
  const [form, setForm] = useState(defaults)
  // One-line entry ("lab due fri ELEC 2501 2h") fills the fields below; a
  // field the user edits by hand is no longer overwritten by the line.
  const [line, setLine] = useState('')
  const [matches, setMatches] = useState([])
  const [touched, setTouched] = useState(() => new Set())
  const [error, setError] = useState(null)
  const [status, setStatus] = useState(null)
  const [saving, setSaving] = useState(false)

  function set(field) {
    return e => {
      const value = e.target.value
      setForm(prev => ({ ...prev, [field]: value }))
      if (line) setTouched(prev => new Set(prev).add(field))
    }
  }

  function onLineChange(e) {
    const text = e.target.value
    setLine(text)
    setError(null)
    const parsed = parseQuickAdd(text, { today, courses })
    const base = defaults()
    const fromLine = {
      title:          parsed.title ?? '',
      course:         parsed.course ?? '',
      dueDate:        parsed.dueDate ?? base.dueDate,
      dueTime:        parsed.dueTime ?? '',
      priority:       parsed.priority ?? base.priority,
      estimatedHours: parsed.estimatedHours ?? '',
    }
    setForm(prev => Object.fromEntries(
      FORM_FIELDS.map(f => [f, touched.has(f) ? prev[f] : fromLine[f]]),
    ))
    setMatches(text.trim() ? parsed.matches : [])
  }

  async function submit(e) {
    e.preventDefault()
    // "Test 1 !high" typed in the Title box: the flag sets the priority.
    const flagged = extractPriorityFlag(form.title)
    const title    = flagged.title.trim()
    const priority = flagged.priority ?? form.priority
    if (!title) {
      setError(line ? 'Add a title, e.g. "lab report fri".' : 'Title is required.')
      ;(line ? lineRef : titleRef).current?.focus()
      return
    }
    if (!form.dueDate) { setError('Due date is required.'); return }
    setError(null)
    setSaving(true)
    const hours = Number(form.estimatedHours)
    const ok = await onAdd({
      title,
      course: form.course.trim(),
      dueDate: form.dueDate,
      ...(form.dueTime ? { dueTime: form.dueTime } : {}),
      priority,
      ...(form.estimatedHours !== '' && hours > 0 ? { estimatedHours: hours } : {}),
    })
    setSaving(false)
    if (ok) {
      setStatus(`Added “${title}” — due ${dueLabel(form.dueDate, today, form.dueTime).toLowerCase()}.`)
      if (line) {
        // Typed as one line: start the next one from a clean slate.
        setForm(defaults())
        setLine('')
        setMatches([])
        setTouched(new Set())
        lineRef.current?.focus()
      } else {
        setForm(prev => ({ ...prev, title: '' }))
        titleRef.current?.focus()
      }
    } else {
      setStatus(null)
      setError('Could not add the assignment. Try again.')
    }
  }

  return (
    <form className="qp-add" onSubmit={submit} noValidate>
      <div className="qp-field qp-field--wide">
        <label htmlFor={`${ids}-line`}>Type it</label>
        <input
          id={`${ids}-line`} ref={lineRef} value={line} onChange={onLineChange}
          placeholder="e.g. lab report due fri ELEC 2501 2h !high" autoComplete="off" spellCheck={false}
          aria-describedby={`${ids}-understood`}
        />
        <p id={`${ids}-understood`} className="qp-understood" aria-live="polite">
          {matches.length
            ? <>Understood: {matches.map(m => (
                <span key={m.type} className="qp-understood-chip">{UNDERSTOOD_LABELS[m.type](m.value)}</span>
              ))}</>
            : line.trim()
              ? 'No date, course or priority found yet: due tomorrow by default.'
              : 'Dates (fri, tomorrow, nov 12), times (5pm), courses, !high / !low, estimates (2h). Enter adds it.'}
        </p>
      </div>
      <div className="qp-field qp-field--wide">
        <label htmlFor={`${ids}-title`}>Title</label>
        <input
          id={`${ids}-title`} ref={titleRef} value={form.title} onChange={set('title')}
          placeholder="e.g. Lab 5 report" autoComplete="off"
          aria-invalid={error?.startsWith('Title') || undefined}
        />
      </div>
      <div className="qp-field">
        <label htmlFor={`${ids}-course`}>Course</label>
        <input id={`${ids}-course`} value={form.course} onChange={set('course')} placeholder="Optional" autoComplete="off" />
      </div>
      <div className="qp-field">
        <label htmlFor={`${ids}-due`}>Due</label>
        <input id={`${ids}-due`} type="date" value={form.dueDate} onChange={set('dueDate')} />
      </div>
      <div className="qp-field">
        <label htmlFor={`${ids}-time`}>Time</label>
        <input id={`${ids}-time`} type="time" value={form.dueTime} onChange={set('dueTime')} title="Optional. Empty = end of day." />
      </div>
      <div className="qp-field">
        <label htmlFor={`${ids}-priority`}>Priority</label>
        <select id={`${ids}-priority`} value={form.priority} onChange={set('priority')}>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>
      <div className="qp-field">
        <label htmlFor={`${ids}-hours`}>Estimate (h)</label>
        <input
          id={`${ids}-hours`} type="number" min="0" step="0.5" inputMode="decimal"
          value={form.estimatedHours} onChange={set('estimatedHours')} placeholder="Optional"
        />
      </div>
      <button type="submit" className="qp-add-btn" disabled={saving}>
        {saving ? 'Adding…' : 'Add'}
      </button>
      <p className={`qp-add-msg${error ? ' qp-add-msg--error' : ''}`} role="status" aria-live="polite">
        {error ?? status ?? ''}
      </p>
    </form>
  )
}

// ── Panel ─────────────────────────────────────────────────────────────────────

function QuickPanel({
  assignments,
  loading = false,
  defaultPriority = 'medium',
  onToggle,
  onAdd,
  onNavigate,
  onClose,
  focus,
  focusToday,
  initialTab = 'today',
  classMeetings = [],
  classBreaks = [],
  now,
}) {
  const ids = useId()
  const [tab, setTab] = useState(initialTab)
  const [busyIds, setBusyIds] = useState(() => new Set())
  const tabRefs = useRef({})

  // `now` is only passed by tests; otherwise recompute with the assignments.
  const data = useMemo(() => buildQuickPanelData(assignments, now ?? new Date()), [assignments, now])
  const courses = useMemo(() => listCourses(assignments), [assignments])

  async function complete(id) {
    setBusyIds(prev => new Set(prev).add(id))
    try {
      await onToggle(id)
    } finally {
      setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  function openAssignments() {
    onNavigate?.('assignments')
    onClose?.()
  }

  function onTabKeyDown(e) {
    const i = tabs.findIndex(t => t.id === tab)
    let next = null
    if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length]
    if (e.key === 'ArrowLeft')  next = tabs[(i - 1 + tabs.length) % tabs.length]
    if (e.key === 'Home')       next = tabs[0]
    if (e.key === 'End')        next = tabs[tabs.length - 1]
    if (!next) return
    e.preventDefault()
    setTab(next.id)
    tabRefs.current[next.id]?.focus()
  }

  // The Focus tab appears only when the host provides a timer.
  const tabs = focus ? TABS : TABS.filter(t => t.id !== 'focus')

  const listProps = { today: data.today, now: now ?? new Date(), busyIds, onComplete: complete, onOpen: openAssignments }

  return (
    <div className="qp">
      <div className="qp-header">
        <div className="qp-tabs" role="tablist" aria-label="Quick Panel" onKeyDown={onTabKeyDown}>
          {tabs.map(t => (
            <button
              key={t.id}
              ref={el => { tabRefs.current[t.id] = el }}
              type="button"
              role="tab"
              id={`${ids}-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`${ids}-panel`}
              tabIndex={tab === t.id ? 0 : -1}
              className={`qp-tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {onClose && (
          <button type="button" className="qp-close" onClick={onClose} aria-label="Close Quick Panel">×</button>
        )}
      </div>

      <div
        className="qp-body"
        role="tabpanel"
        id={`${ids}-panel`}
        aria-labelledby={`${ids}-tab-${tab}`}
        aria-busy={loading || undefined}
      >
        {loading && tab !== 'add' && tab !== 'focus' ? (
          <p className="qp-empty">Loading assignments…</p>
        ) : tab === 'today' ? (
          <TodayTab data={data} listProps={listProps} onTab={setTab} classMeetings={classMeetings} classBreaks={classBreaks} now={now ?? new Date()} />
        ) : tab === 'upcoming' ? (
          <UpcomingTab data={data} listProps={listProps} onViewAll={openAssignments} />
        ) : tab === 'focus' && focus ? (
          <FocusTab focus={focus} focusToday={focusToday} assignments={assignments} />
        ) : tab === 'stats' ? (
          <StatsTab stats={data.stats} />
        ) : (
          <QuickAddTab today={data.today} defaultPriority={defaultPriority} courses={courses} onAdd={onAdd} />
        )}
      </div>
    </div>
  )
}

export default QuickPanel
