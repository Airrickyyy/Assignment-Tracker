import { useState } from 'react'
import ClassModal from './ClassModal'
import ImportTimetableModal from './ImportTimetableModal'
import TermBreaksPanel from './TermBreaksPanel'
import { CourseSwatch } from '../../lib/courseColors'
import {
  formatDateRange, formatTime, groupByWeekday, isoWeekday, kindLabel, meetsInWeekOf, termState, visibleWeekdays,
} from '../../lib/classSchedule'

/** "starts Jan 6" / "ended Dec 8" for a class outside its term today. */
function termLabel(meeting, now) {
  const state = termState(meeting, now)
  if (state === 'upcoming') return ` · starts ${formatDateRange(meeting.startsOn)}`
  if (state === 'ended') return ` · ended ${formatDateRange(meeting.endsOn)}`
  return ''
}
import './ScheduleView.css'

/**
 * Weekly class timetable. `onAdd(form)`, `onUpdate(id, form)` and
 * `onDelete(id)` return true on success (errors show in the app banner).
 */
function ScheduleView({
  meetings, loading, courses, onAdd, onUpdate, onDelete, onImport,
  onSetTerm, breaks = [], onChangeBreaks, now = new Date(),
}) {
  // null = closed, 'new' = adding, meeting object = editing
  const [editing, setEditing] = useState(null)
  const [importing, setImporting] = useState(false)

  const days   = visibleWeekdays(meetings)
  const groups = groupByWeekday(meetings)
  const today  = isoWeekday(now)

  return (
    <div className="schedule-view">
      <div className="schedule-view-header">
        <p className="schedule-view-intro">
          Your weekly classes. They show on the Dashboard and in the Quick Panel.
        </p>
        <div className="schedule-view-actions">
          {onImport && (
            <button className="btn-import" onClick={() => setImporting(true)}>
              Import from Carleton Central
            </button>
          )}
          <button className="btn-add" onClick={() => setEditing('new')}>
            + Add Class
          </button>
        </div>
      </div>

      {!loading && meetings.length === 0 ? (
        <div className="schedule-empty">
          <p>No classes yet.</p>
          <p className="schedule-empty-hint">
            Import your registration worksheet from Carleton Central, or add each course once and pick every day it meets.
          </p>
        </div>
      ) : (
        <div className="week-grid" style={{ '--days': days.length }}>
          {days.map(d => (
            <section
              key={d.value}
              className={`week-day ${d.value === today ? 'is-today' : ''}`}
              aria-label={d.long}
            >
              <h2 className="week-day-name">
                {d.short}
                {d.value === today && <span className="week-day-today">Today</span>}
              </h2>
              {groups[d.value].length === 0 ? (
                <p className="week-day-free">Free</p>
              ) : (
                <ul className="week-day-classes">
                  {groups[d.value].map(m => (
                    <li key={m.id}>
                      <button className={`class-card ${termState(m, now) ? 'is-off-term' : ''}`} onClick={() => setEditing(m)}>
                        <span className="class-card-time">
                          {formatTime(m.startTime)} – {formatTime(m.endTime)}
                        </span>
                        <span className="class-card-course">
                          <CourseSwatch course={m.course} />
                          {m.course}
                        </span>
                        <span className="class-card-meta">
                          {kindLabel(m.kind)}
                          {m.weekAnchor ? ` · ${meetsInWeekOf(m, now) ? 'this week' : 'next week'}, every other week` : ''}
                          {m.location ? ` · ${m.location}` : ''}
                          {termLabel(m, now)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {onChangeBreaks && !loading && (
        <TermBreaksPanel
          // Re-seed the term fields when classes are added or removed (not on
          // a term save, so its "Saved" note stays).
          key={meetings.map(m => m.id).join()}
          meetings={meetings}
          onSetTerm={onSetTerm}
          breaks={breaks}
          onChangeBreaks={onChangeBreaks}
          now={now}
        />
      )}

      {importing && (
        <ImportTimetableModal existing={meetings} onImport={onImport} onClose={() => setImporting(false)} />
      )}

      {editing && (
        <ClassModal
          initial={editing === 'new' ? null : editing}
          courses={courses}
          onClose={() => setEditing(null)}
          onSave={form => (editing === 'new' ? onAdd(form) : onUpdate(editing.id, form))}
          onDelete={() => onDelete(editing.id)}
        />
      )}
    </div>
  )
}

export default ScheduleView
