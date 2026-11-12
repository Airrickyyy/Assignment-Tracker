import { useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CourseSwatch } from '../../lib/courseColors'
import { breakOn, classesOnDate, formatTime, kindLabel, toMinutes } from '../../lib/classSchedule'
import { compareDue, isPastDue } from '../../lib/dueTime'
import { localDateStr, shiftDays } from '../../lib/quickPanel'
import '../assignments/AssignmentModal.css'
import './DayTimelineModal.css'

/**
 * One day in detail (Calendar → double-click a day): that day's classes as a
 * timeline and the assignments due, by due time. Arrows / ← → step a day.
 */
function DayTimelineModal({ dateKey, assignments, meetings, breaks = [], onChangeDate, onClose, now = new Date() }) {
  const dialogRef = useRef(null)
  const date = new Date(`${dateKey}T00:00:00`)
  const isToday = dateKey === localDateStr(now)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  const classes = classesOnDate(meetings, date, breaks)
  const dayOff = breakOn(breaks, date)
  const due = assignments.filter(a => a.dueDate === dateKey).sort(compareDue)

  const handleClose = useCallback(() => onClose(), [onClose])

  useEffect(() => {
    dialogRef.current?.focus()
    function onKey(e) {
      if (e.key === 'Escape') handleClose()
      else if (e.key === 'ArrowLeft') onChangeDate(shiftDays(dateKey, -1))
      else if (e.key === 'ArrowRight') onChangeDate(shiftDays(dateKey, 1))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [dateKey, onChangeDate, handleClose])

  const title = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  // Rendered on <body> so no page container can clip or offset it: it always
  // sits front and centre over the whole window.
  return createPortal(
    <div className="modal-backdrop day-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) handleClose() }}>
      <div className="day-modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialogRef}>
        <div className="day-modal-header">
          <button className="day-modal-step" onClick={() => onChangeDate(shiftDays(dateKey, -1))} aria-label="Previous day">‹</button>
          <h2 className="day-modal-title">
            {title}
            {isToday && <span className="day-modal-today">Today</span>}
          </h2>
          <button className="day-modal-step" onClick={() => onChangeDate(shiftDays(dateKey, 1))} aria-label="Next day">›</button>
          <button className="day-modal-close" onClick={handleClose} aria-label="Close">×</button>
        </div>

        <section className="day-modal-section" aria-label="Classes">
          <h3 className="day-modal-heading">Classes</h3>
          {classes.length === 0 ? (
            <p className="day-modal-empty">
              {dayOff
                ? `No classes${dayOff.label ? ` · ${dayOff.label}` : ''}.`
                : meetings.length ? 'No classes.' : 'No class schedule yet. Add it on the Schedule page.'}
            </p>
          ) : (
            <ol className="day-timeline">
              {classes.map(m => {
                const state = !isToday ? '' : nowMinutes >= toMinutes(m.endTime) ? 'is-past' : nowMinutes >= toMinutes(m.startTime) ? 'is-now' : ''
                return (
                  <li key={m.id} className={`day-class ${state}`}>
                    <span className="day-time">
                      <span>{formatTime(m.startTime)}</span>
                      <span className="day-time-end">{formatTime(m.endTime)}</span>
                    </span>
                    <span className="day-class-bar" aria-hidden="true" />
                    <span className="day-class-body">
                      <span className="day-class-name">
                        <CourseSwatch course={m.course} />
                        {m.course} · {kindLabel(m.kind)}
                        {state === 'is-now' && <span className="day-now">Now</span>}
                      </span>
                      <span className="day-class-meta">
                        {[m.location, m.weekAnchor ? 'every other week' : ''].filter(Boolean).join(' · ') || ' '}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section className="day-modal-section" aria-label="Due">
          <h3 className="day-modal-heading">Due</h3>
          {due.length === 0 ? (
            <p className="day-modal-empty">Nothing due.</p>
          ) : (
            <ul className="day-due-list">
              {due.map(a => {
                const done = a.status === 'completed'
                const late = !done && isPastDue(a, now)
                return (
                  <li key={a.id} className={`day-due ${done ? 'is-done' : ''}`}>
                    <span className={`day-due-time ${late ? 'is-late' : ''}`}>
                      {a.dueTime ? formatTime(a.dueTime) : 'End of day'}
                    </span>
                    <span className={`day-due-dot priority--${a.priority}`} aria-hidden="true" />
                    <span className="day-due-body">
                      <span className="day-due-title">{a.title}</span>
                      <span className="day-due-meta">
                        {a.course && <><CourseSwatch course={a.course} />{a.course}</>}
                        {done ? ' · done' : late ? ' · overdue' : ''}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>,
    document.body,
  )
}

export default DayTimelineModal
