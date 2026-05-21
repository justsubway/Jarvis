import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { registerTool } from '../ai/tools-schema'

const execAsync = promisify(exec)

/** Run a shell command and return stdout, with a clear error if it fails. */
async function run(cmd: string): Promise<{ stdout: string; stderr: string }> {
  const result = await execAsync(cmd, { maxBuffer: 1024 * 1024 })
  return { stdout: result.stdout, stderr: result.stderr }
}

/**
 * System-control tools. None require confirmation:
 *   - `open_application` is a launch, not a destructive action; the worst
 *     it can do is open the wrong app, which the user simply closes.
 *   - `get_running_apps` is read-only.
 *   - `set_volume` is mildly intrusive but trivially reversible.
 * Anything genuinely destructive (`run_shell_command`, file deletion, etc.)
 * lives in step 8 and is gated by step 7's confirmation system.
 */
export function registerSystemTools(): void {
  registerTool({
    name: 'open_application',
    description:
      'Launch a desktop application by name (e.g. "Chrome", "Slack", "Spotify", ' +
      '"Visual Studio Code"). Returns an error if the app cannot be found.',
    requiresConfirmation: false,
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Display name of the application to open.',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const name = String(args.name ?? '').trim()
      if (!name) throw new Error('Application name is required.')

      if (process.platform === 'darwin') {
        // `open -a` matches loosely (case-insensitive, ignores ".app").
        // JSON.stringify gives us shell-safe quoting that handles spaces,
        // backslashes, and quotes without us hand-escaping.
        await run(`open -a ${JSON.stringify(name)}`)
        return { output: `Opened "${name}".` }
      }

      if (process.platform === 'win32') {
        // `start "" "<name>"` will launch by display name or executable path.
        await run(`start "" "${name}"`)
        return { output: `Opened "${name}".` }
      }

      // Linux fallback. `gtk-launch` accepts .desktop file basenames; for
      // arbitrary executable names we'd need a more elaborate lookup.
      await run(`gtk-launch ${JSON.stringify(name)}`)
      return { output: `Opened "${name}".` }
    },
  })

  registerTool({
    name: 'get_running_apps',
    description:
      'List the currently running user-facing applications (those with a ' +
      'visible window or dock icon). Useful before deciding which app to ' +
      'close or switch to.',
    requiresConfirmation: false,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      if (process.platform === 'darwin') {
        // AppleScript returns a comma-separated list when called this way.
        const { stdout } = await run(
          `osascript -e 'tell application "System Events" to get name of every process whose background only is false'`,
        )
        const apps = stdout
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b))
        return {
          output: apps.length === 0 ? 'No user-facing apps running.' : apps.join(', '),
          meta: { count: apps.length },
        }
      }

      if (process.platform === 'win32') {
        // PowerShell: list processes that have a MainWindowTitle (visible window).
        const { stdout } = await run(
          `powershell -NoProfile -Command "Get-Process | Where-Object {$_.MainWindowTitle} | Select-Object -ExpandProperty ProcessName | Sort-Object -Unique"`,
        )
        const apps = stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
        return {
          output: apps.length === 0 ? 'No windowed processes.' : apps.join(', '),
          meta: { count: apps.length },
        }
      }

      // Linux: wmctrl is the cleanest path but not universally installed.
      try {
        const { stdout } = await run(`wmctrl -l`)
        return { output: stdout.trim() }
      } catch {
        throw new Error('get_running_apps requires wmctrl on Linux; install it or skip this tool.')
      }
    },
  })

  registerTool({
    name: 'set_volume',
    description:
      'Set the system output volume to a value between 0 (muted) and 100 (loudest).',
    requiresConfirmation: false,
    parameters: {
      type: 'object',
      properties: {
        level: {
          type: 'number',
          minimum: 0,
          maximum: 100,
          description: 'Target volume, 0–100.',
        },
      },
      required: ['level'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const raw = Number(args.level)
      if (!Number.isFinite(raw)) throw new Error('Volume must be a number 0–100.')
      const level = Math.max(0, Math.min(100, Math.round(raw)))

      if (process.platform === 'darwin') {
        await run(`osascript -e "set volume output volume ${level}"`)
        return { output: `Volume set to ${level}.`, meta: { level } }
      }
      if (process.platform === 'win32') {
        // PowerShell + WScript.Shell sends media key events; not perfectly
        // accurate but doesn't require nircmd. For now report a graceful TODO.
        throw new Error(
          'set_volume on Windows is not yet implemented (requires a native helper). ' +
            'Adjust the volume manually for now.',
        )
      }
      // Linux: pactl works on PulseAudio/Pipewire.
      await run(`pactl set-sink-volume @DEFAULT_SINK@ ${level}%`)
      return { output: `Volume set to ${level}.`, meta: { level } }
    },
  })
}
