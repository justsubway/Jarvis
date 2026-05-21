import { useEffect, useRef } from 'react'
import type { ConfirmDecision, ConfirmRequestEvent } from '@shared/types'

interface ConfirmationModalProps {
  request: ConfirmRequestEvent
  onDecide: (decision: ConfirmDecision) => void
}

/**
 * Permission prompt for confirmation-required tools. Rendered as an
 * absolutely-positioned card on top of the chat area with a translucent
 * backdrop, so the rest of the overlay remains visible (and visually
 * dimmed). Keyboard:
 *
 *   - Enter / Y       → Allow once
 *   - A               → Always allow this tool
 *   - Esc / N         → Deny
 *
 * Voice trigger words are recognised by `useVoice` once it knows a
 * confirmation is pending — that lives in a follow-up so the modal stays
 * focused on rendering.
 */
export function ConfirmationModal(props: ConfirmationModalProps): JSX.Element {
  const { request, onDecide } = props
  const allowBtnRef = useRef<HTMLButtonElement>(null)

  // Autofocus the safest action — "Allow once" is non-destructive (it just
  // proceeds with what the model already wanted) but still requires a
  // deliberate keypress, so we focus it for fast keyboard confirmation.
  useEffect(() => {
    allowBtnRef.current?.focus()
  }, [request.callId])

  // Global keyboard shortcuts while the modal is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Don't hijack typing into the chat input — but the modal blocks
      // pointer events behind it, so the input shouldn't have focus while
      // we're rendered. The check is belt-and-braces.
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        // Only react to Esc when typing.
        if (e.key === 'Escape') {
          e.preventDefault()
          onDecide('deny')
        }
        return
      }

      if (e.key === 'Enter' || e.key === 'y' || e.key === 'Y') {
        e.preventDefault()
        onDecide('allow')
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault()
        onDecide('always')
      } else if (e.key === 'Escape' || e.key === 'n' || e.key === 'N') {
        e.preventDefault()
        onDecide('deny')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDecide])

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center p-4 backdrop-blur-md">
      <div className="absolute inset-0 bg-black/60" aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="jarvis-confirm-title"
        aria-describedby="jarvis-confirm-summary"
        className="animate-fade-in relative w-full max-w-md rounded-2xl border border-jarvis-accent/30 bg-jarvis-bg/95 p-5 text-sm shadow-2xl shadow-jarvis-accent/20"
      >
        <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-jarvis-accent/80">
          <span aria-hidden>⚠</span>
          <span>Confirmation required</span>
        </div>
        <h2
          id="jarvis-confirm-title"
          className="mb-2 text-base font-semibold text-jarvis-text"
        >
          {request.displayName}
        </h2>
        <p id="jarvis-confirm-summary" className="mb-4 text-jarvis-text/90">
          {request.summary}
        </p>
        <details className="mb-4 cursor-pointer text-xs text-jarvis-text/60">
          <summary className="select-none outline-none">View raw arguments</summary>
          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-black/40 p-2 text-[11px] text-jarvis-text/70">
            {JSON.stringify(request.args, null, 2)}
          </pre>
        </details>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onDecide('deny')}
            className="rounded-lg border border-jarvis-text/15 px-3 py-1.5 text-jarvis-text/80 transition hover:border-jarvis-text/30 hover:text-jarvis-text"
          >
            No <kbd className="ml-1 text-[10px] text-jarvis-text/40">Esc</kbd>
          </button>
          <button
            type="button"
            onClick={() => onDecide('always')}
            className="rounded-lg border border-jarvis-accent/30 px-3 py-1.5 text-jarvis-text/90 transition hover:border-jarvis-accent/60 hover:text-jarvis-text"
          >
            Always <kbd className="ml-1 text-[10px] text-jarvis-text/40">A</kbd>
          </button>
          <button
            type="button"
            ref={allowBtnRef}
            onClick={() => onDecide('allow')}
            className="rounded-lg bg-jarvis-accent px-4 py-1.5 font-medium text-jarvis-bg shadow-lg shadow-jarvis-accent/30 transition hover:bg-jarvis-accent/90 focus:outline-none focus:ring-2 focus:ring-jarvis-accent/40"
          >
            Allow <kbd className="ml-1 text-[10px] opacity-60">↵</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
