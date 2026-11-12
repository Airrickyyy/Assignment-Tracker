import { daysUntil } from '../../lib/assignmentStatus'
import './UpcomingDeadlines.css'
import { CourseSwatch } from '../../lib/courseColors'
import { compareDue, dueTimeSuffix } from '../../lib/dueTime'

function formatDate(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function daysLeft(dateStr, status, today) {
  const diff = daysUntil(dateStr, today)
  if (status === 'overdue' || diff < 0) return { label: 'Overdue', cls: 'tag--overdue' }
  if (diff === 0) return { label: 'Today', cls: 'tag--today' }
  if (diff === 1) return { label: '1 day', cls: 'tag--soon' }
  if (diff <= 3) return { label: `${diff} days`, cls: 'tag--soon' }
  return { label: `${diff} days`, cls: 'tag--normal' }
}

function UpcomingDeadlines({ assignments, today }) {
  const upcoming = assignments
    .filter(a => a.status !== 'completed')
    .sort(compareDue)
    .slice(0, 6)

  return (
    <section className="deadlines-section">
      <h2 className="section-title">Upcoming Deadlines</h2>
      <ul className="deadlines-list">
        {upcoming.map(a => {
          const { label, cls } = daysLeft(a.dueDate, a.status, today)
          return (
            <li key={a.id} className="deadline-item">
              <div className={`deadline-priority priority--${a.priority}`} aria-hidden="true" />
              <div className="deadline-info">
                <span className="deadline-title">{a.title}</span>
                <span className="deadline-course"><CourseSwatch course={a.course} />{a.course}</span>
              </div>
              <div className="deadline-meta">
                <span className="deadline-date">{formatDate(a.dueDate)}{dueTimeSuffix(a)}</span>
                <span className={`deadline-tag ${cls}`}>{label}</span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default UpcomingDeadlines
