import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '../assignments/AssignmentModal.css'
import { CLASS_KINDS, WEEKDAYS, formatTime } from '../../lib/classSchedule'
import { detectBiweekly, parseWorksheet, toMeetings } from '../../lib/timetableImport'

const dayNames = weekdays => weekdays.map(d => WEEKDAYS[d - 1].short).join(' ')

/**
 * Paste a Carleton Central registration worksheet (optionally with the weekly
 * timetable below it, which reveals every-other-week sections), check the
 * preview, then add the classes. `onImport(meetings)` returns true on success.
 */
function ImportTimetableModal({ existing, onImport, onClose }) {
  const [text, setText] = useState('')
  // Per-section choices the user changed in the preview, by CRN.
  const [overrides, setOverrides] = useState({})
  const [saving, setSaving] = useState(false)
  // Optional term (migration 013), applied to every imported class.
  const [term, setTerm] = useState({ startsOn: '', endsOn: '' })
  const textRef = useRef(null)

  useEffect(() => { textRef.current?.focus() }, [])

  const handleClose = useCallback(() => onClose(), [onClose])
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') handleClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [handleClose])

  const parsed = useMemo(() => {
    const { classes, skipped } = parseWorksheet(text)
    const biweekly = detectBiweekly(text, classes)
    return {
      skipped,
      classes: classes.map(c => ({
        ...c,
        include: true,
        weekAnchor: biweekly[c.crn] ?? null,
        detected: Boolean(biweekly[c.crn]),
        ...overrides[c.crn],
      })),
    }
  }, [text, overrides])

  const chosen = parsed.classes.filter(c => c.include)
  const meetings = toMeetings(chosen, existing)
  const alreadyThere = chosen.reduce((n, c) => n + c.weekdays.length, 0) - meetings.length
  const missingAnchor = chosen.some(c => c.weekAnchor === '')
  const termError = term.startsOn && term.endsOn && term.endsOn < term.startsOn

  function change(crn, patch) {
    setOverrides(prev => ({ ...prev, [crn]: { ...prev[crn], ...patch } }))
  }

  async function submit(e) {
    e.preventDefault()
    if (!meetings.length || missingAnchor || termError) return
    setSaving(true)
    const ok = await onImport(meetings.map(m => ({
      ...m, startsOn: term.startsOn || null, endsOn: term.endsOn || null,
    })))
    setSaving(false)
    if (ok) onClose()
  }

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) handleClose() }}>
      <div className="modal import-modal" role="dialog" aria-modal="true" aria-label="Import timetable">
        <div className="modal-header">
          <h2 className="modal-title">Import Timetable</h2>
          <button className="modal-close-btn" onClick={handleClose} aria-label="Close">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" width="15" height="15" aria-hidden="true">
              <path d="M4 4l12 12M16 4L4 16" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form className="modal-form" onSubmit={submit} noValidate>
          <div className="form-field">
            <label className="form-label" htmlFor="import-text">Registration worksheet</label>
            <textarea
              id="import-text"
              ref={textRef}
              className="form-input form-textarea import-text"
              value={text}
              onChange={e => { setText(e.target.value); setOverrides({}) }}
              rows={6}
              placeholder="Paste your worksheet here"
              aria-describedby="import-help"
            />
            <span id="import-help" className="form-hint">
              In Carleton Central, open your registration worksheet, select everything (Ctrl+A), copy (Ctrl+C) and paste here.
              To catch every-other-week labs, also paste two or more weeks of your timetable below it, including their
              “Week Starting” lines. Nothing is saved until you click Add.
            </span>
          </div>

          {text.trim() && (
            parsed.classes.length === 0 ? (
              <p className="import-empty">No classes found. Make sure the lines with CRNs, days and times are included.</p>
            ) : (
              <ul className="import-list" aria-label="Classes found">
                {parsed.classes.map(c => (
                  <li key={c.crn} className={`import-row ${c.include ? '' : 'is-off'}`}>
                    <label className="import-include">
                      <input
                        type="checkbox"
                        checked={c.include}
                        onChange={e => change(c.crn, { include: e.target.checked })}
                        aria-label={`Include ${c.course} ${c.section}`}
                      />
                      <span className="import-course">{c.course} <span className="import-section">{c.section}</span></span>
                    </label>
                    <span className="import-when">
                      {dayNames(c.weekdays)} · {formatTime(c.startTime)}–{formatTime(c.endTime)}
                    </span>
                    <select
                      className="form-input form-select import-kind"
                      value={c.kind}
                      onChange={e => change(c.crn, { kind: e.target.value })}
                      aria-label={`Type of ${c.course} ${c.section}`}
                    >
                      {CLASS_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                    <label className="import-biweekly">
                      <input
                        type="checkbox"
                        checked={c.weekAnchor !== null}
                        onChange={e => change(c.crn, { weekAnchor: e.target.checked ? '' : null })}
                      />
                      Every other week
                    </label>
                    {c.weekAnchor !== null && (
                      <span className="import-anchor">
                        <label htmlFor={`anchor-${c.crn}`}>Meets on</label>
                        <input
                          id={`anchor-${c.crn}`}
                          type="date"
                          className={`form-input ${c.weekAnchor === '' ? 'form-input--error' : ''}`}
                          value={c.weekAnchor}
                          onChange={e => change(c.crn, { weekAnchor: e.target.value })}
                        />
                        {c.detected && <span className="form-hint">Found in your timetable: only some weeks have it.</span>}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}

          {parsed.skipped.length > 0 && (
            <p className="form-hint">
              Skipped (no class times): {parsed.skipped.map(l => /\b[A-Z]{4}\s?\d{4}\s+[A-Z0-9]+/.exec(l)?.[0] ?? l).join(', ')}
            </p>
          )}

          {parsed.classes.length > 0 && (
            <div className="form-field">
              <span className="form-label">Term (optional)</span>
              <div className="term-fields">
                <label className="term-field">
                  <span>First day of classes</span>
                  <input
                    type="date"
                    className="form-input"
                    value={term.startsOn}
                    onChange={e => setTerm(prev => ({ ...prev, startsOn: e.target.value }))}
                  />
                </label>
                <label className="term-field">
                  <span>Last day of classes</span>
                  <input
                    type="date"
                    className={`form-input ${termError ? 'form-input--error' : ''}`}
                    value={term.endsOn}
                    onChange={e => setTerm(prev => ({ ...prev, endsOn: e.target.value }))}
                  />
                </label>
              </div>
              <span className="form-hint">
                The worksheet doesn’t include term dates. Set them here or later on the Schedule page.
              </span>
              {termError && <span className="form-error">Last day must be on or after the first day.</span>}
            </div>
          )}

          <div className="modal-footer">
            <span className="import-summary" role="status">
              {missingAnchor
                ? 'Pick a date for each every-other-week class.'
                : chosen.length
                  ? `${meetings.length} meeting${meetings.length === 1 ? '' : 's'} to add${alreadyThere ? ` · ${alreadyThere} already in your schedule` : ''}`
                  : ''}
            </span>
            <button type="button" className="btn-modal-cancel" onClick={handleClose}>Cancel</button>
            <button type="submit" className="btn-modal-save" disabled={saving || !meetings.length || missingAnchor || Boolean(termError)}>
              {saving ? 'Adding…' : `Add ${meetings.length || ''} ${meetings.length === 1 ? 'class' : 'classes'}`.replace('  ', ' ')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ImportTimetableModal
