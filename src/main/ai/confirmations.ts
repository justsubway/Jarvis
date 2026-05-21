import type { ConfirmDecision } from '@shared/types'

/**
 * Pending-confirmations registry.
 *
 * When a tool call requires user approval, the OpenAI loop calls
 * `waitForDecision(callId)` and pauses until the renderer sends back a
 * `ConfirmResponsePayload`, at which point the corresponding promise
 * resolves with the user's decision.
 *
 * Callers must guarantee `callId` uniqueness — we use OpenAI's tool_call.id,
 * which is already unique per request.
 *
 * If a request is aborted (e.g. the user dismissed the overlay mid-stream),
 * `cancelAll('deny')` resolves every outstanding confirmation as denied so
 * the awaiting generator can clean up rather than hang forever.
 */

interface PendingEntry {
  resolve: (decision: ConfirmDecision) => void
  toolName: string
}

const pending = new Map<string, PendingEntry>()

export function waitForDecision(callId: string, toolName: string): Promise<ConfirmDecision> {
  if (pending.has(callId)) {
    // Should never happen with OpenAI ids, but be safe: superseding an old
    // request implicitly denies it.
    pending.get(callId)?.resolve('deny')
  }
  return new Promise<ConfirmDecision>((resolve) => {
    pending.set(callId, { resolve, toolName })
  })
}

export function respondToDecision(callId: string, decision: ConfirmDecision): void {
  const entry = pending.get(callId)
  if (!entry) return // Late / duplicate response — silently drop.
  pending.delete(callId)
  entry.resolve(decision)
}

/** Resolve every outstanding confirmation with `decision`. Used when a chat
 *  is aborted so awaiting tool loops can unwind cleanly. */
export function cancelAll(decision: ConfirmDecision = 'deny'): void {
  for (const [, entry] of pending) entry.resolve(decision)
  pending.clear()
}

/** Number of outstanding confirmations — handy for tests / diagnostics. */
export function pendingCount(): number {
  return pending.size
}
