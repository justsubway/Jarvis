import { useEffect, useState } from 'react'
import type { SystemStatsEvent } from '@shared/types'

const DEFAULT_STATS: SystemStatsEvent = {
  cpuPercent: 0,
  memoryPercent: 0,
  memoryUsedBytes: 0,
  memoryTotalBytes: 0,
  networkInterface: null,
  localIp: null,
  pingMs: null,
  uptimeSeconds: 0,
  loadAverage1m: null,
}

/**
 * Live system telemetry for the HUD side panels. The main process pushes
 * a fresh `SystemStatsEvent` once per second while the overlay is visible.
 *
 * On first mount we render the defaults (all zeros) so the panels have
 * stable dimensions before the first heartbeat arrives.
 */
export function useSystemStats(): SystemStatsEvent {
  const [stats, setStats] = useState<SystemStatsEvent>(DEFAULT_STATS)

  useEffect(() => {
    const off = window.jarvis.onSystemStats(setStats)
    return off
  }, [])

  return stats
}
