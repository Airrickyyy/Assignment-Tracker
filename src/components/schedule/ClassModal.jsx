import { useCallback, useEffect, useRef, useState } from 'react'
import '../assignments/AssignmentModal.css'
import { CLASS_KINDS, WEEKDAYS, validateClass } from '../../lib/classSchedule'

const EMPTY_FORM = {
  course: '',
  kind: 'lecture',
  weekdays: [],
  startTime: '',
  endTime: '',
  location: '',
  biweekly: false,
  weekAnchor: '',
  startsOn: '',
  endsOn: '',
}

function toFormValues(meeting) {
  return {
    course:    meeting.course,
    kind:      meeting.kind,
    weekdays:  [meeting.weekday],
    startTime: meeting.startTime,
    endTime:   meeting.endTime,
    location:  meeting.location ?? '',
    biweekly:  Boolean(meeting.weekAnchor),
    weekAnchor: meeting.weekAnchor ?? '',
    startsOn:  meeting.startsOn ?? '',
    endsOn:    meeting.endsOn ?? '',
  }
}

/**
 * Add a class (several days at once) or edit one meeting.
 * onSave receives { course, kind, weekdays, startTime, endTime, location }.
 */
function ClassModal({ initial, courses = [], onSave, onDelete, onClose }) {
  const editing = Boolean(initial)
  const [form, setForm] = useState(() => (initial ? toFormValues(initial) : EMPTY_FORM))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const firstInputRef = useRef(null)

  useEffect(() => { firstInputRef.current?.focus() }, [])

  const handleClose = useCallback(() => onClose(), [onClose])

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') handleClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [handleClose])

  function set(name, value) {
    setForm(prev => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: undefined }))
  }

  function toggleDay(day) {
    // Editing changes one meeting, so it has exactly one day.
    const next = editing
      ? [day]
      : form.weekdays.includes(day)
        ? form.weekdays.filter(d => d !== day)
        : [...form.weekdays, day].sort()
    set('weekdays', next)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const errs = validateClass(form)
    if (Object.keys(errs).length > 0) {
      setErrors(errs)
      return
    }
    setSaving(true)
    const { biweekly, ...fields } = form
    const ok = await onSave({
      ...fields,
      course: form.course.trim(),
      location: form.location.trim(),
      weekAnchor: biweekly ? form.weekAnchor : null,
      startsOn: form.startsOn || null,
      endsOn: form.endsOn || null,
    })
    setSaving(false)
    if (ok) onClose()
  }

  async function handleDelete() {
    setSaving(true)
    const ok = await onDelete()
    setSaving(false)
    if (ok) onClose()
  }

  function handleBackdropClick(e) {
    if (e.target === e.currentTarget) handleClose()
  }

  return (
    <div className="modal-backdrop" onClick={handleBackdropClick}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={editing ? 'Edit class' : 'Add class'}>
        <div className="modal-header">
          <h2 className="modal-title">{editing ? 'Edit Class' : 'Add Class'}</h2>
          <button className="modal-close-btn" onClick={handleClose} aria-label="Close">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15" aria-hidden="true">
              <path d="M4 4l12 12M16 4L4 16" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form className="modal-form" onSubmit={handleSubmit} noValidate>
          <div className="form-row">
            <div className="form-field">
              <label className="form-label" htmlFor="class-course">
                Course <span className="form-required">*</span>
              </label>
              <input
                ref={firstInputRef}
                id="class-course"
                type="text"
                list="class-course-options"
                className={`form-input ${errors.course ? 'form-input--error' : ''}`}
                value={form.course}
                onChange={e => set('course', e.target.value)}
                placeholder="e.g. SYSC 2310"
                autoComplete="off"
              />
              <datalist id="class-course-options">
                {courses.map(c => <option key={c} value={c} />)}
              </datalist>
              {errors.course && <span className="form-error">{errors.course}</span>}
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="class-kind">Type</label>
              <select
                id="class-kind"
                className="form-input form-select"
                value={form.kind}
                onChange={e => set('kind', e.target.value)}
              >
                {CLASS_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </div>
          </div>

          <fieldset className="form-field class-days">
            <legend className="form-label">
              {editing ? 'Day' : 'Days'} <span className="form-required">*</span>
            </legend>
            <div className="class-day-options">
              {WEEKDAYS.map(d => (
                <button
                  key={d.value}
                  type="button"
                  className={`class-day ${form.weekdays.includes(d.value) ? 'active' : ''}`}
                  aria-pressed={form.weekdays.includes(d.value)}
                  aria-label={d.long}
                  onClick={() => toggleDay(d.value)}
                >
                  {d.short}
                </button>
              ))}
            </div>
            {errors.weekdays && <span className="form-error">{errors.weekdays}</span>}
          </fieldset>

          <div className="form-row">
            <div className="form-field">
              <label className="form-label" htmlFor="class-start">
                Starts <span className="form-required">*</span>
              </label>
              <input
                id="class-start"
                type="time"
                className={`form-input ${errors.startTime ? 'form-input--error' : ''}`}
                value={form.startTime}
                onChange={e => set('startTime', e.target.value)}
              />
              {errors.startTime && <span className="form-error">{errors.startTime}</span>}
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="class-end">
                Ends <span className="form-required">*</span>
              </label>
              <input
                id="class-end"
                type="time"
                className={`form-input ${errors.endTime ? 'form-input--error' : ''}`}
                value={form.endTime}
                onChange={e => set('endTime', e.target.value)}
              />
              {errors.endTime && <span className="form-error">{errors.endTime}</span>}
            </div>
          </div>

          <div className="form-field">
            <label className="class-biweekly">
              <input
                type="checkbox"
                checked={form.biweekly}
                onChange={e => set('biweekly', e.target.checked)}
              />
              Every other week
            </label>
            {form.biweekly && (
              <>
                <label className="form-label" htmlFor="class-anchor">
                  A date it meets <span className="form-required">*</span>
                </label>
                <input
                  id="class-anchor"
                  type="date"
                  className={`form-input ${errors.weekAnchor ? 'form-input--error' : ''}`}
                  value={form.weekAnchor}
                  onChange={e => set('weekAnchor', e.target.value)}
                  aria-describedby="class-anchor-hint"
                />
                <span id="class-anchor-hint" className="form-hint">
                  Any date in a week it happens. It then shows every second week from there.
                </span>
                {errors.weekAnchor && <span className="form-error">{errors.weekAnchor}</span>}
              </>
            )}
          </div>

          <div className="form-row">
            <div className="form-field">
              <label className="form-label" htmlFor="class-starts-on">First class</label>
              <input
                id="class-starts-on"
                type="date"
                className="form-input"
                value={form.startsOn}
                onChange={e => set('startsOn', e.target.value)}
                aria-describedby="class-term-hint"
              />
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="class-ends-on">Last class</label>
              <input
                id="class-ends-on"
                type="date"
                className={`form-input ${errors.endsOn ? 'form-input--error' : ''}`}
                value={form.endsOn}
                onChange={e => set('endsOn', e.target.value)}
                aria-describedby="class-term-hint"
              />
              {errors.endsOn && <span className="form-error">{errors.endsOn}</span>}
            </div>
          </div>
          <span id="class-term-hint" className="form-hint class-term-hint">
            Optional. Leave blank and the class repeats every week with no end.
          </span>

          <div className="form-field">
            <label className="form-label" htmlFor="class-location">Room</label>
            <input
              id="class-location"
              type="text"
              className="form-input"
              value={form.location}
              onChange={e => set('location', e.target.value)}
              placeholder="e.g. Mackenzie 4359"
              autoComplete="off"
            />
          </div>

          <div className="modal-footer">
            {editing && (
              <button type="button" className="btn-modal-cancel class-delete" onClick={handleDelete} disabled={saving}>
                Delete
              </button>
            )}
            <button type="button" className="btn-modal-cancel" onClick={handleClose}>
              Cancel
            </button>
            <button type="submit" className="btn-modal-save" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Class'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ClassModal
