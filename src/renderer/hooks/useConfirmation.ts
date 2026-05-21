import { useCallback, useEffect, useState } from 'react'
import type { ConfirmDecision, ConfirmRequestEvent } from '@shared/types'

interface UseConfirmationResult {
  /** The currently-active confirmation, or null when nothing is pending. */
  pending: ConfirmRequestEvent | null
  /** Resolve the pending confirmation with the user's decision. */
  decide: (decision: ConfirmDecision) => void
}

/**
 * Owns the renderer's view of pending tool confirmations.
 *
 * Subscribes to `jarvis:confirm-request` events and holds the most recent
 * one in state. The modal component consumes `pending` to know whether to
 * render itself, and calls `decide` to send the user's choice back to the
 * main process.
 *
 * If multiple confirmations were ever to arrive in flight, only the latest
 * is shown — earlier ones get implicitly denied when the user dismisses the
 * overlay (the main process cancels all on hide). For the tools we have
 * today, the model only ever produces one tool call per round, so this
 * single-pending design is sufficient.
 */
export function useConfirmation(): UseConfirmationResult {
  const [pending, setPending] = useState<ConfirmRequestEvent | null>(null)

  useEffect(() => {
    const off = window.jarvis.onConfirmRequest((event) => {
      setPending(event)
    })
    return off
  }, [])

  const decide = useCallback(
    (decision: ConfirmDecision) => {
      if (!pending) return
      window.jarvis.respondToConfirmation({ callId: pending.callId, decision })
      setPending(null)
    },
    [pending],
  )

  return { pending, decide }
}
