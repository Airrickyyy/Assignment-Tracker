import { useState, useEffect } from 'react'
import { breakOn, formatTime, kindLabel, todaysClasses } from '../../lib/classSchedule'
import { CourseSwatch } from '../../lib/courseColors'
import './TodaySchedule.css'

/** Today's classes from the weekly schedule, with the current one highlighted. */
function TodaySchedule({ meetings, breaks = [], onNavigate }) {
  const [now, setNow] = useState(() => new Date())

  // Update every minute so active/past classes track real time
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const classes = todaysClasses(meetings, now, breaks)
  const dayOff = breakOn(breaks, now)

  return (
    <section className="schedule-section">
      <h2 className="section-title">Today's Schedule</h2>
      {classes.length === 0 ? (
        <div className="schedule-none">
          <p>
            {dayOff
              ? `No classes today${dayOff.label ? ` · ${dayOff.label}` : ''}.`
              : meetings.length ? 'No classes today.' : 'Your class schedule is empty.'}
          </p>
          <button className="schedule-none-link" onClick={() => onNavigate?.('schedule')}>
            {meetings.length ? 'View week' : 'Add your classes'}
          </button>
        </div>
      ) : (
        <ul className="schedule-list">
          {classes.map((item, index) => (
            <li
              key={item.id}
              className={`schedule-item ${item.state === 'past' ? 'past' : ''} ${item.state === 'now' ? 'active' : ''}`}
              data-last={index === classes.length - 1 ? 'true' : undefined}
            >
              <div className="schedule-time">
                <span className="schedule-time-start">{formatTime(item.startTime)}</span>
                <span className="schedule-time-end">{formatTime(item.endTime)}</span>
              </div>

              <div className="schedule-bar">
                <div className="schedule-bar-track" />
                <div className={`schedule-bar-dot dot--class ${item.state === 'now' ? 'dot--active' : ''}`} />
              </div>

              <div className="schedule-content">
                <span className="schedule-title">
                  <CourseSwatch course={item.course} />
                  {item.course} · {kindLabel(item.kind)}
                </span>
                <span className="schedule-subtitle">
                  {item.state === 'now' ? 'Now' : item.location || ' '}
                  {item.state === 'now' && item.location ? ` · ${item.location}` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default TodaySchedule
