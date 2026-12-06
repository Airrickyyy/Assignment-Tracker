import { useState } from 'react'
import { CourseSwatch } from '../../lib/courseColors'
import {
  LEARNING_KINDS, formatWeek, learningKindLabel, learningStatus, timeLeft, validateLearningItem,
} from '../../lib/learningList'
import './LearningView.css'

const EMPTY_FORM = { text: '', kind: 'learn', course: '' }

function ItemRow({ item, onToggle, onDelete, busy }) {
  return (
    <li className={`learn-item ${item.done ? 'is-done' : ''}`}>
      <label className="learn-check">
        <input
          type="checkbox"
          checked={item.done}
          disabled={busy}
          onChange={e => onToggle(item.id, e.target.checked)}
          aria-label={`${item.done ? 'Mark not done' : 'Mark done'}: ${item.text}`}
        />
        <span className="learn-text">{item.text}</span>
      </label>
      <span className="learn-meta">
        <span className={`learn-kind learn-kind--${item.kind}`}>{learningKindLabel(item.kind)}</span>
        {item.course && <span className="learn-course"><CourseSwatch course={item.course} />{item.course}</span>}
      </span>
      {onDelete && (
        <button
          type="button"
          className="learn-delete"
          onClick={() => onDelete(item.id)}
          disabled={busy}
          aria-label={`Delete: ${item.text}`}
        >
          ×
        </button>
      )}
    </li>
  )
}

/**
 * Weekly learning list: things to learn / things not understood in class,
 * due Sunday 11:59 PM. `onAdd(form)`, `onToggle(id, done)` and
 * `onDelete(id)` return true on success. Items left over from past weeks
 * can only be checked off, not deleted: finishing them is what will
 * unblock apps once blocking exists (user decision 2026-11-12).
 */
function LearningView({ items, loading, courses = [], onAdd, onToggle, onDelete, blocker, now = new Date() }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState({})
  const [busyId, setBusyId] = useState(null)
  const [adding, setAdding] = useState(false)

  const status = learningStatus(items, now)
  const total = status.thisWeek.length
  const allDone = total > 0 && status.doneCount === total

  function set(name, value) {
    setForm(prev => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: undefined }))
  }

  async function submit(e) {
    e.preventDefault()
    const errs = validateLearningItem(form)
    if (Object.keys(errs).length) { setErrors(errs); return }
    setAdding(true)
    const ok = await onAdd({ ...form, text: form.text.trim(), course: form.course.trim(), weekStart: status.weekStart })
    setAdding(false)
    if (ok) setForm(prev => ({ ...EMPTY_FORM, kind: prev.kind, course: prev.course }))
  }

  async function run(id, action) {
    setBusyId(id)
    await action()
    setBusyId(null)
  }

  const toggle = (id, done) => run(id, () => onToggle(id, done))
  const remove = id => run(id, () => onDelete(id))

  return (
    <div className="learning-view">
      {status.wouldBlock && (
        <section className="learn-overdue" aria-label="Unfinished from earlier weeks">
          <h2 className="learn-heading">Unfinished from earlier weeks</h2>
          <p className="learn-overdue-hint">
            {blocker?.installed
              ? 'Instagram and YouTube are blocked on this computer until these are checked off (it updates within a minute).'
              : "Check these off to clear them. Set up blocking in Settings (desktop app) to block Instagram and YouTube until they're done."}
          </p>
          <ul className="learn-list">
            {status.overdue.map(item => (
              <ItemRow key={item.id} item={item} onToggle={toggle} busy={busyId === item.id} />
            ))}
          </ul>
        </section>
      )}

      <section className="learn-week" aria-label="This week">
        <div className="learn-week-header">
          <div>
            <h2 className="learn-heading">This week · {formatWeek(status.weekStart)}</h2>
            <p className="learn-due">Due Sunday 11:59 PM · {timeLeft(now)}</p>
          </div>
          {total > 0 && (
            <span className={`learn-progress ${allDone ? 'is-complete' : ''}`} role="status">
              {allDone ? 'All done' : `${status.doneCount} / ${total} done`}
            </span>
          )}
        </div>

        <form className="learn-form" onSubmit={submit} noValidate>
          <input
            type="text"
            className={`form-input learn-input ${errors.text ? 'form-input--error' : ''}`}
            value={form.text}
            onChange={e => set('text', e.target.value)}
            placeholder="e.g. How Thevenin equivalents work"
            maxLength={300}
            aria-label="What to learn"
          />
          <div className="learn-kind-toggle" role="group" aria-label="Type">
            {LEARNING_KINDS.map(k => (
              <button
                key={k.value}
                type="button"
                className={`learn-kind-option ${form.kind === k.value ? 'active' : ''}`}
                aria-pressed={form.kind === k.value}
                onClick={() => set('kind', k.value)}
              >
                {k.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            list="learn-course-options"
            className="form-input learn-course-input"
            value={form.course}
            onChange={e => set('course', e.target.value)}
            placeholder="Course (optional)"
            aria-label="Course"
            autoComplete="off"
          />
          <datalist id="learn-course-options">
            {courses.map(c => <option key={c} value={c} />)}
          </datalist>
          <button type="submit" className="btn-add" disabled={adding}>
            {adding ? 'Adding…' : 'Add'}
          </button>
        </form>
        {errors.text && <span className="form-error">{errors.text}</span>}

        {loading ? null : total === 0 ? (
          <p className="learn-empty">
            Nothing on this week's list yet. Add what you didn't understand in class or want to learn.
          </p>
        ) : (
          <ul className="learn-list">
            {status.thisWeek.map(item => (
              <ItemRow key={item.id} item={item} onToggle={toggle} onDelete={remove} busy={busyId === item.id} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export default LearningView
