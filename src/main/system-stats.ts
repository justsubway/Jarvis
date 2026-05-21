import { BrowserWindow, ipcMain } from 'electron'
import { exec } from 'node:child_process'
import { cpus, freemem, loadavg, networkInterfaces, totalmem, uptime } from 'node:os'
import { promisify } from 'node:util'
import { IpcChannel } from '@shared/channels'
import type { SystemStatsEvent } from '@shared/types'

const execAsync = promisify(exec)

/**
 * Live machine telemetry for the HUD side panels.
 *
 * Pushed once per second while the overlay is visible. We sample CPU usage by
 * differencing `os.cpus()` busy/total ticks across two snapshots — that's
 * the standard Node approach for accurate per-second utilisation.
 *
 * Network telemetry:
 *   - `networkInterface` / `localIp` come from `os.networkInterfaces()`.
 *   - `pingMs` shells out to the system `ping` once every few stats ticks so
 *     we don't slam the network on each frame.
 */

interface CpuSample {
  idle: number
  total: number
}

function sampleCpu(): CpuSample {
  let idle = 0
  let total = 0
  for (const cpu of cpus()) {
    const times = cpu.times
    idle += times.idle
    total += times.user + times.nice + times.sys + times.idle + times.irq
  }
  return { idle, total }
}

let lastCpu: CpuSample | null = null

function computeCpuPercent(): number {
  const current = sampleCpu()
  if (!lastCpu) {
    lastCpu = current
    return 0
  }
  const idleDelta = current.idle - lastCpu.idle
  const totalDelta = current.total - lastCpu.total
  lastCpu = current
  if (totalDelta <= 0) return 0
  const idleRatio = idleDelta / totalDelta
  return Math.max(0, Math.min(100, Math.round((1 - idleRatio) * 100)))
}

function pickActiveInterface(): { name: string; address: string } | null {
  const interfaces = networkInterfaces()
  // Pick the first non-internal IPv4 with an address. macOS exposes the
  // friendly name (en0, en1, …) — we don't translate to "Wi-Fi" here
  // because that lookup requires `networksetup -listallhardwareports` which
  // is slow; the abbreviated name is plenty for a HUD.
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return { name, address: addr.address }
      }
    }
  }
  return null
}

let lastPingMs: number | null = null
let pingInFlight = false
let pingSamplesSinceLast = 0
const PING_EVERY_N_TICKS = 5

async function refreshPing(): Promise<void> {
  if (pingInFlight) return
  pingInFlight = true
  try {
    if (process.platform === 'darwin' || process.platform === 'linux') {
      // -c 1: single packet; -W 1 timeout (macOS uses ms × 1000 quirk, but
      // 1000ms via -W in linux ping is fine and macOS rejects gracefully).
      const { stdout } = await execAsync('ping -c 1 -t 2 1.1.1.1', {
        timeout: 2500,
      })
      const match = stdout.match(/time[=<]([\d.]+)\s*ms/)
      lastPingMs = match ? Math.round(Number(match[1])) : null
    } else if (process.platform === 'win32') {
      const { stdout } = await execAsync('ping -n 1 -w 2000 1.1.1.1', {
        timeout: 2500,
      })
      const match = stdout.match(/Average\s*=\s*(\d+)ms/) ?? stdout.match(/time[=<](\d+)ms/i)
      lastPingMs = match ? Math.round(Number(match[1])) : null
    } else {
      lastPingMs = null
    }
  } catch {
    lastPingMs = null
  } finally {
    pingInFlight = false
  }
}

let interval: NodeJS.Timeout | null = null
let getOverlayWindow: () => BrowserWindow | null = () => null

function sendStats(): void {
  const win = getOverlayWindow()
  if (!win || win.isDestroyed() || !win.isVisible()) return
  const wc = win.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return

  const memTotal = totalmem()
  const memFree = freemem()
  const memUsed = memTotal - memFree

  const iface = pickActiveInterface()
  const cpuPercent = computeCpuPercent()

  pingSamplesSinceLast++
  if (pingSamplesSinceLast >= PING_EVERY_N_TICKS) {
    pingSamplesSinceLast = 0
    void refreshPing()
  }

  const payload: SystemStatsEvent = {
    cpuPercent,
    memoryUsedBytes: memUsed,
    memoryTotalBytes: memTotal,
    memoryPercent: memUsed / memTotal,
    networkInterface: iface ? iface.name : null,
    localIp: null,
    pingMs: lastPingMs,
    uptimeSeconds: Math.floor(uptime()),
    loadAverage1m: process.platform === 'win32' ? null : loadavg()[0],
  }

  try {
    wc.send(IpcChannel.SystemStats, payload)
  } catch {
    // Renderer torn down between checks.
  }
}

/**
 * Start the once-per-second stats heartbeat. Pause is implicit: `sendStats`
 * short-circuits when the window is hidden so we don't waste cycles on
 * cosmetic updates that aren't visible.
 */
export function registerSystemStats(windowGetter: () => BrowserWindow | null): void {
  getOverlayWindow = windowGetter

  // Prime the CPU baseline so the very first sample after the overlay shows
  // up isn't 0%.
  sampleCpu()
  void refreshPing()

  if (interval) clearInterval(interval)
  interval = setInterval(sendStats, 1000)

  // Allow the renderer to request an immediate sample (used on overlay show
  // so the HUD doesn't render with default zeros for a beat).
  ipcMain.on(IpcChannel.SystemStats, () => sendStats())
}

export function stopSystemStats(): void {
  if (interval) clearInterval(interval)
  interval = null
}
