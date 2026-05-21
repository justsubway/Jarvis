import { HudPanel } from './HudPanel'

interface TimePanelProps {
  now: Date
}

function pad(n: number): string {
  return n.toString().padStart(2, '0')
}

export function TimePanel(props: TimePanelProps): JSX.Element {
  const { now } = props
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  const seconds = pad(now.getSeconds())
  const date = now
    .toLocaleDateString(undefined, {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .toUpperCase()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <HudPanel label="Time" align="right">
      <div className="flex items-baseline gap-1 font-mono text-jarvis-text">
        <span className="text-[28px] font-light leading-none tabular-nums tracking-tight">
          {time}
        </span>
        <span className="text-xs tabular-nums text-jarvis-text/60">:{seconds}</span>
      </div>
      <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.18em] text-jarvis-text/70">
        {date}
      </div>
      <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-jarvis-text/50">
        {tz}
      </div>
    </HudPanel>
  )
}
