import { useCallback, useEffect, useRef, useState } from 'react'
import { HudPanel } from './HudPanel'

interface WaveformPanelProps {
  /** Current mic input level, 0..1. Used as the "current" sample. */
  level: number
  /** Whether the user is actively dictating. Stops the trail decay otherwise. */
  active: boolean
  /** When false, hide LIVE/IDLE and level readout under the bars. */
  showStatusText?: boolean
}

const HISTORY = 48
const TICK_MS = 60

/**
 * Rolling bar visualisation of recent mic input.
 *
 * A 60 ms `setInterval` ticks the circular buffer forward — when the user
 * is actively dictating we push the current `level`, otherwise we decay
 * the tail of the buffer so the bars smoothly settle back to flat.
 */
export function WaveformPanel(props: WaveformPanelProps): JSX.Element {
  const { level, active } = props
  const samplesRef = useRef<number[]>(Array.from({ length: HISTORY }, () => 0))
  const levelRef = useRef(level)
  const activeRef = useRef(active)
  levelRef.current = level
  activeRef.current = active

  const [, setTick] = useState(0)
  const bump = useCallback(() => setTick((x) => (x + 1) % 1_000_000), [])

  useEffect(() => {
    const id = window.setInterval(() => {
      const samples = samplesRef.current
      samples.shift()
      const next = activeRef.current
        ? levelRef.current
        : Math.max(0, samples[samples.length - 1] * 0.82)
      samples.push(next)
      bump()
    }, TICK_MS)
    return () => window.clearInterval(id)
  }, [bump])

  const samples = samplesRef.current
  return (
    <HudPanel label="Voice Input" align="left">
      <svg viewBox="0 0 200 36" className="block w-full">
        {samples.map((s, i) => {
          const h = Math.max(2, Math.min(36, s * 80))
          const y = (36 - h) / 2
          const x = (i / HISTORY) * 200
          const w = 200 / HISTORY - 1.5
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={w}
              height={h}
              rx={0.5}
              className={
                active && i === samples.length - 1
                  ? 'fill-jarvis-accent'
                  : 'fill-jarvis-accent/45'
              }
            />
          )
        })}
      </svg>
      {props.showStatusText !== false && (
        <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-jarvis-text/60">
          <span>{active ? 'LIVE' : 'IDLE'}</span>
          <span className="tabular-nums">
            {Math.round(level * 100).toString().padStart(2, '0')} dB
          </span>
        </div>
      )}
    </HudPanel>
  )
}
