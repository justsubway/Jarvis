import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { registerTool } from '../ai/tools-schema'

const execAsync = promisify(exec)

/**
 * Screenshot tools.
 *
 * macOS's `screencapture -c` writes the captured image directly to the
 * clipboard with no file ever touching disk — exactly the workflow Sir
 * asked for: "take a screenshot, copy to clipboard, the file is gone after
 * paste". There's literally nothing to delete because nothing was saved.
 *
 *   - `take_screenshot`                  → full screen, to clipboard
 *   - `take_screenshot_selection`        → interactive crosshair selection
 *   - `take_screenshot_window`           → click target window
 *
 * Windows / Linux equivalents are scaffolded but require helper binaries
 * (Snipping Tool, scrot, grim) that aren't reliably available — for now
 * those platforms return a clear error.
 */

async function captureMacOS(modeArg: string): Promise<void> {
  // -c → clipboard, -x → no shutter sound. The mode flag adjusts behaviour:
  // (no flag) full screen, -i interactive selection, -iW interactive window.
  const cmd = `screencapture -c -x ${modeArg}`.trim()
  await execAsync(cmd)
}

export function registerScreenshotTools(): void {
  registerTool({
    name: 'take_screenshot',
    displayName: 'Take a screenshot',
    description:
      "Capture the entire screen and place it on the user's clipboard. Use " +
      "this when the user says 'screenshot', 'screen grab', 'capture the " +
      "screen', etc. The image is clipboard-only — no file is written, so " +
      'pasting once and forgetting about it is fine.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      if (process.platform !== 'darwin') {
        throw new Error('Screenshot capture is only implemented on macOS at the moment.')
      }
      await captureMacOS('')
      return {
        output:
          'Screenshot copied to clipboard. Paste it anywhere with Cmd+V — ' +
          'no file was written.',
      }
    },
  })

  registerTool({
    name: 'take_screenshot_selection',
    displayName: 'Screenshot a selected area',
    description:
      'Begin an interactive crosshair selection so the user can drag a ' +
      'rectangle on screen; the cropped image is then placed on the clipboard. ' +
      "Use this when the user says 'screenshot of part of my screen', " +
      "'grab a region', or 'snip something'.",
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      if (process.platform !== 'darwin') {
        throw new Error('Selection screenshots are only implemented on macOS at the moment.')
      }
      await captureMacOS('-i')
      return {
        output:
          'Selection screenshot copied to clipboard once the drag was ' +
          'completed. (If the user pressed Esc, nothing changed.)',
      }
    },
  })

  registerTool({
    name: 'take_screenshot_window',
    displayName: 'Screenshot a specific window',
    description:
      'Wait for the user to click the window they want to capture, then ' +
      'place that window image on the clipboard. Use this when the user ' +
      "says 'screenshot this app', 'grab my browser window', etc.",
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      if (process.platform !== 'darwin') {
        throw new Error('Window screenshots are only implemented on macOS at the moment.')
      }
      await captureMacOS('-iW')
      return {
        output:
          'Window screenshot copied to clipboard once the user clicked their ' +
          'chosen window.',
      }
    },
  })
}
