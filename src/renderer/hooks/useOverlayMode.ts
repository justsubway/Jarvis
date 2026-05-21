import { useCallback, useEffect, useState } from 'react'
import type { OverlayMode } from '@shared/types'

/**
 * Track the current overlay mode (fullscreen / compact) as pushed from the
 * main process. The main process owns the source of truth; we just mirror
 * it here and expose a callback to flip it from the renderer.
 */
export function useOverlayMode(): { mode: OverlayMode; toggle: () => Promise<void> } {
  const [mode, setMode] = useState<OverlayMode>('fullscreen')

  useEffect(() => {
    const off = window.jarvis.onOverlayMode(({ mode: next }) => setMode(next))
    return off
  }, [])

  const toggle = useCallback(async (): Promise<void> => {
    const next = await window.jarvis.toggleOverlayMode()
    setMode(next)
  }, [])

  return { mode, toggle }
}
