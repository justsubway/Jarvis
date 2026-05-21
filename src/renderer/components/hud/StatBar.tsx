interface StatBarProps {
  label: string
  /** 0 to 1. Clamped on render. */
  value: number
  /** Optional right-aligned value text (e.g. "34%", "12 GB"). */
  display?: string
}

/**
 * Single labelled progress bar — used inside the SYSTEM METRICS panel for
 * CPU / memory / etc. Colour scales from cyan → amber → red as the bar
 * fills, so the HUD looks "alive" without needing a separate alert state.
 */
export function StatBar(props: StatBarProps): JSX.Element {
  const { label, value, display } = props
  const pct = Math.max(0, Math.min(1, value)) * 100
  const colour =
    pct > 85 ? 'bg-jarvis-danger' : pct > 60 ? 'bg-jarvis-warning' : 'bg-jarvis-accent'
  return (
    <div className="flex items-center gap-2 py-[3px] font-mono text-[10px] uppercase tracking-wider">
      <span className="w-16 shrink-0 text-jarvis-text/70">{label}</span>
      <div className="h-1 flex-1 overflow-hidden rounded-sm bg-jarvis-accent/10">
        <div
          className={`${colour} h-full rounded-sm transition-[width] duration-500 ease-out`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-12 shrink-0 text-right tabular-nums text-jarvis-text/90">
        {display ?? `${Math.round(pct)}%`}
      </span>
    </div>
  )
}
