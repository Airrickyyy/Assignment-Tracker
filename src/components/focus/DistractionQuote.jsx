import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatClock } from '../../lib/focusTimer'
import '../assignments/AssignmentModal.css'
import './DistractionQuote.css'

/**
 * Shown when Instagram was opened during a focus session: the session has
 * been stopped (and logged if ≥1 min) — `focusedMs` is how long it lasted.
 */
function DistractionQuote({ quote, focusedMs, onRestart, onClose }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    dialogRef.current?.focus()
    function onKey(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div
        className="modal distraction-modal" role="dialog" aria-modal="true"
        aria-labelledby="distraction-title" tabIndex={-1} ref={dialogRef}
      >
        <p className="distraction-kicker" id="distraction-title">Instagram detected · focus stopped</p>
        <blockquote className="distraction-quote">
          <p>“{quote.text}”</p>
          <footer>— {quote.author}</footer>
        </blockquote>
        <p className="distraction-detail">
          You focused for <strong>{formatClock(focusedMs, { roundUp: false })}</strong> before switching.
        </p>
        <div className="distraction-actions">
          <button type="button" className="btn-modal-save" onClick={onRestart}>Back to work</button>
          <button type="button" className="btn-modal-cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default DistractionQuote
