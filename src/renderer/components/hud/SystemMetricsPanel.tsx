import type { SystemStatsEvent } from '@shared/types'
import { HudPanel } from './HudPanel'
import { StatBar } from './StatBar'

interface SystemMetricsPanelProps {
  stats: SystemStatsEvent
}

function formatBytes(n: number): string {
  if (n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i >= 3 ? 1 : 0)} ${units[i]}`
}

export function SystemMetricsPanel(props: SystemMetricsPanelProps): JSX.Element {
  const { stats } = props
  return (
    <HudPanel label="System Metrics" align="left">
      <StatBar label="CPU" value={stats.cpuPercent / 100} display={`${stats.cpuPercent}%`} />
      <StatBar
        label="Memory"
        value={stats.memoryPercent}
        display={`${Math.round(stats.memoryPercent * 100)}%`}
      />
      <StatBar
        label="Load"
        value={stats.loadAverage1m === null ? 0 : Math.min(1, stats.loadAverage1m / 8)}
        display={stats.loadAverage1m === null ? '—' : stats.loadAverage1m.toFixed(2)}
      />
      <div className="mt-2 flex items-center justify-between border-t border-jarvis-accent/15 pt-1.5 font-mono text-[9px] uppercase tracking-wider text-jarvis-text/60">
        <span>RAM</span>
        <span className="tabular-nums">
          {formatBytes(stats.memoryUsedBytes)} / {formatBytes(stats.memoryTotalBytes)}
        </span>
      </div>
    </HudPanel>
  )
}
