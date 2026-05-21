import { useEffect, useState } from 'react'

/**
 * Re-renders every second with the current time. Used by the HUD time panel.
 * Sleeps when the document is hidden (compact mode → click outside → hide)
 * so we don't keep waking the renderer's event loop when nothing's visible.
 */
export function useClock(): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer: number | null = null
    const tick = (): void => setNow(new Date())

    const start = (): void => {
      if (timer !== null) return
      tick()
      timer = window.setInterval(tick, 1000)
    }

    const stop = (): void => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
    }

    const onVisibility = (): void => {
      if (document.hidden) stop()
      else start()
    }

    document.addEventListener('visibilitychange', onVisibility)
    start()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [])

  return now
}
