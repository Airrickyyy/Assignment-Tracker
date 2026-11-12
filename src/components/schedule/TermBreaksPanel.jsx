import { useState } from 'react'
import { breakOn, formatDateRange, sortBreaks, validateBreak } from '../../lib/classSchedule'

/** The term dates every class shares, or '' when they differ / are unset. */
function sharedDate(meetings, field) {
  const values = new Set(meetings.map(m => m[field] ?? ''))
  return values.size === 1 ? [...values][0] : ''
}

/**
 * Schedule → Term & days off. Term: one date range applied to every class
 * (`onSetTerm(startsOn, endsOn)` returns true on success). Days off: ranges
 * with no classes at all, saved with preferences (`onChangeBreaks(list)`).
 */
function TermBreaksPanel({ meetings, onSetTerm, breaks = [], onChangeBreaks, now = new Date() }) {
  const [term, setTerm] = useState(() => ({
    startsOn: sharedDate(meetings, 'startsOn'),
    endsOn: sharedDate(meetings, 'endsOn'),
  }))
  const [termStatus, setTermStatus] = useState(null) // null | 'saving' | 'saved'
  const [form, setForm] = useState({ label: '', start: '', end: '' })
  const [errors, setErrors] = useState({})

  const termError = term.startsOn && term.endsOn && term.endsOn < term.startsOn
    ? 'Must be on or after the first day.'
    : null
  const current = breakOn(breaks, now)

  function changeTerm(field, value) {
    setTerm(prev => ({ ...prev, [field]: value }))
    setTermStatus(null)
  }

  async function applyTerm(e) {
    e.preventDefault()
    if (termError || !meetings.length) return
    setTermStatus('saving')
    const ok = await onSetTerm(term.startsOn || null, term.endsOn || null)
    setTermStatus(ok ? 'saved' : null)
  }

  function setField(name, value) {
    setForm(prev => ({ ...prev, [name]: value }))
    if (errors[name]) setErrors(prev => ({ ...prev, [name]: undefined }))
  }

  function addBreak(e) {
    e.preventDefault()
    const label = form.label.trim()
    const errs = validateBreak({ ...form, label })
    if (breaks.length >= 30) errs.start = 'You can keep up to 30 days off. Remove an old one first.'
    if (Object.keys(errs).length) { setErrors(errs); return }
    const entry = { label, start: form.start, end: form.end || form.start }
    if (!breaks.some(b => b.start === entry.start && b.end === entry.end)) {
      onChangeBreaks(sortBreaks([...breaks, entry]))
    }
    setForm({ label: '', start: '', end: '' })
  }

  function removeBreak(target) {
    onChangeBreaks(breaks.filter(b => b !== target))
  }

  return (
    <section className="term-panel" aria-label="Term and days off">
      <form className="term-block" onSubmit={applyTerm} noValidate>
        <h2 className="term-heading">Term</h2>
        <p className="term-hint">Classes only show between these dates. Leave a side blank for no limit.</p>
        <div className="term-fields">
          <label className="term-field">
            <span>First day</span>
            <input
              type="date"
              className="form-input"
              value={term.startsOn}
              onChange={e => changeTerm('startsOn', e.target.value)}
              aria-label="Term first day"
            />
          </label>
          <label className="term-field">
            <span>Last day</span>
            <input
              type="date"
              className={`form-input ${termError ? 'form-input--error' : ''}`}
              value={term.endsOn}
              onChange={e => changeTerm('endsOn', e.target.value)}
              aria-label="Term last day"
            />
          </label>
          <button
            type="submit"
            className="btn-import"
            disabled={!meetings.length || Boolean(termError) || termStatus === 'saving'}
          >
            {termStatus === 'saving' ? 'Saving…' : 'Apply to all classes'}
          </button>
        </div>
        {termError && <span className="form-error">{termError}</span>}
        {termStatus === 'saved' && <span className="term-saved" role="status">Saved for every class.</span>}
      </form>

      <div className="term-block">
        <h2 className="term-heading">Days off</h2>
        <p className="term-hint">Reading week, holidays, any day with no classes at all.</p>
        {current && (
          <p className="term-today" role="status">
            No classes today{current.label ? ` · ${current.label}` : ''}
          </p>
        )}
        {breaks.length > 0 && (
          <ul className="break-list" aria-label="Days off">
            {sortBreaks(breaks).map(b => {
              const range = formatDateRange(b.start, b.end)
              return (
                <li key={`${b.start}|${b.end}|${b.label}`} className={`break-chip ${b === current ? 'is-now' : ''}`}>
                  <span className="break-label">{b.label || 'No classes'}</span>
                  <span className="break-range">{range}</span>
                  <button
                    type="button"
                    className="break-remove"
                    onClick={() => removeBreak(b)}
                    aria-label={`Remove ${b.label || 'day off'} ${range}`}
                  >
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <form className="term-fields" onSubmit={addBreak} noValidate>
          <label className="term-field term-field--wide">
            <span>Name</span>
            <input
              type="text"
              className={`form-input ${errors.label ? 'form-input--error' : ''}`}
              value={form.label}
              onChange={e => setField('label', e.target.value)}
              placeholder="e.g. Reading week"
              maxLength={60}
              aria-label="Day off name"
            />
          </label>
          <label className="term-field">
            <span>From</span>
            <input
              type="date"
              className={`form-input ${errors.start ? 'form-input--error' : ''}`}
              value={form.start}
              onChange={e => setField('start', e.target.value)}
              aria-label="Day off from"
            />
          </label>
          <label className="term-field">
            <span>To (optional)</span>
            <input
              type="date"
              className={`form-input ${errors.end ? 'form-input--error' : ''}`}
              value={form.end}
              onChange={e => setField('end', e.target.value)}
              aria-label="Day off to"
            />
          </label>
          <button type="submit" className="btn-import">Add day off</button>
        </form>
        {(errors.start || errors.end || errors.label) && (
          <span className="form-error">{errors.start || errors.end || errors.label}</span>
        )}
      </div>
    </section>
  )
}

export default TermBreaksPanel
