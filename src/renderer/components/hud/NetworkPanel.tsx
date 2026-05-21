import type { SystemStatsEvent } from '@shared/types'
import { HudPanel } from './HudPanel'

interface NetworkPanelProps {
  stats: SystemStatsEvent
}

function pingQuality(pingMs: number | null): { label: string; tone: string } {
  if (pingMs === null) return { label: 'OFFLINE', tone: 'text-jarvis-danger' }
  if (pingMs < 30) return { label: 'EXCELLENT', tone: 'text-jarvis-accent' }
  if (pingMs < 80) return { label: 'GOOD', tone: 'text-jarvis-accent/80' }
  if (pingMs < 200) return { label: 'OK', tone: 'text-jarvis-warning' }
  return { label: 'POOR', tone: 'text-jarvis-danger' }
}

function friendlyInterface(name: string | null): string {
  if (!name) return '—'
  // macOS interface names are cryptic; surface a friendlier label.
  if (name === 'en0') return 'Wi-Fi'
  if (name === 'en1') return 'Ethernet'
  return name
}

export function NetworkPanel(props: NetworkPanelProps): JSX.Element {
  const { stats } = props
  const quality = pingQuality(stats.pingMs)
  return (
    <HudPanel label="Network" align="left">
      <div className="space-y-1 font-mono text-[10px] uppercase tracking-wider">
        <Row label="Interface" value={friendlyInterface(stats.networkInterface)} />
        <Row
          label="Latency"
          value={stats.pingMs === null ? '—' : `${stats.pingMs} ms`}
        />
        <div className="flex items-center justify-between pt-1 text-[9px]">
          <span className="text-jarvis-text/60">Signal</span>
          <span className={quality.tone}>{quality.label}</span>
        </div>
      </div>
    </HudPanel>
  )
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-jarvis-text/60">{label}</span>
      <span className="tabular-nums text-jarvis-text/90">{value}</span>
    </div>
  )
}
