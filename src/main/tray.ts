import { Menu, Tray, app, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IpcChannel } from '@shared/channels'
import type { ShowVoiceStatusTextChangedEvent, SilentModeChangedEvent } from '@shared/types'
import { emitToggleListening } from './ipc/voice'
import {
  getShowVoiceStatusText,
  getSilentMode,
  getWakeWordEnabled,
  setShowVoiceStatusText,
  setSilentMode,
  setWakeWordEnabled,
} from './settings'
import { stopSpeaking } from './voice/tts'
import { startWakeWord, stopWakeWord } from './voice/wakeword'
import { getOverlayMode, getOverlayWindow, setOverlayMode, showOverlay, toggleOverlay } from './window'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

let tray: Tray | null = null

/**
 * Returns the absolute path to the @1x tray icon. Electron's nativeImage will
 * automatically pick up `tray@2x.png` and `tray@3x.png` siblings when the
 * display requests higher density variants, so we only need to point at the
 * base file.
 */
function resolveTrayIconPath(): string {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'build', 'tray.png')]
    : [
        // electron-vite ships the main bundle at out/main/index.js, so the
        // project root is two levels up.
        join(__dirname, '../../build/tray.png'),
        // Fallback for unusual cwd setups.
        join(process.cwd(), 'build', 'tray.png'),
      ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return candidates[0]
}

export function createTray(): Tray {
  if (tray) return tray

  const iconPath = resolveTrayIconPath()
  const image = nativeImage.createFromPath(iconPath)

  // On macOS this image renders as a template (auto-tinted by the system),
  // so we need to opt it in explicitly. setTemplateImage is a no-op on Linux
  // and harmless on Windows.
  if (process.platform === 'darwin') {
    image.setTemplateImage(true)
  }

  if (image.isEmpty()) {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Tray icon failed to load from "${iconPath}". ` +
        'Falling back to a text-only menu bar entry. Verify the file exists ' +
        'and is a valid PNG.',
    )
  } else {
    // eslint-disable-next-line no-console
    console.log(
      `[jarvis] Tray icon loaded from "${iconPath}" (${image.getSize().width}×${image.getSize().height}).`,
    )
  }

  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)

  // Always show a short title on macOS in addition to the icon. This guarantees
  // *something* visible even if the menu bar is over-crowded, a menu-bar
  // manager (Bartender / Hidden Bar) hides the icon, or the template image
  // ends up too thin at the user's display scaling. The user can disable this
  // from the Settings panel in step 10 once they've confirmed the icon is
  // working in their environment.
  if (process.platform === 'darwin') {
    tray.setTitle(' Jarvis')
  }

  tray.setToolTip('Jarvis — AI desktop assistant')
  tray.setIgnoreDoubleClickEvents(true)

  rebuildContextMenu()

  // Left-click toggles the overlay (macOS-native pattern à la Raycast).
  tray.on('click', () => toggleOverlay('tray'))

  return tray
}

/** Rebuild the tray context menu — call after any setting that affects the
 *  visible menu state (e.g. silent-mode toggle). */
function rebuildContextMenu(): void {
  if (!tray) return
  const silent = getSilentMode()
  const showVoiceText = getShowVoiceStatusText()
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Jarvis',
      accelerator: 'CommandOrControl+Shift+Space',
      click: () => showOverlay('tray'),
    },
    { type: 'separator' },
    {
      label: 'Listen for "hey jarvis"',
      type: 'checkbox',
      checked: getWakeWordEnabled(),
      click: () => {
        const next = !getWakeWordEnabled()
        setWakeWordEnabled(next)
        if (next) {
          void startWakeWord(() => {
            showOverlay('wake-word')
            emitToggleListening(() => getOverlayWindow(), 'wake-word')
          })
        } else {
          stopWakeWord()
        }
        rebuildContextMenu()
      },
    },
    {
      label: 'Silent mode',
      type: 'checkbox',
      checked: silent,
      click: () => {
        const next = !getSilentMode()
        setSilentMode(next)
        if (next) stopSpeaking()
        rebuildContextMenu()
        // Tell the renderer so the UI mute icon updates.
        const window = getOverlayWindow()
        if (window && !window.isDestroyed()) {
          const wc = window.webContents
          if (wc && !wc.isDestroyed() && !wc.isCrashed()) {
            try {
              const payload: SilentModeChangedEvent = { silent: next }
              wc.send(IpcChannel.SilentModeChanged, payload)
            } catch {
              // ignore
            }
          }
        }
      },
    },
    {
      label: 'Show voice status text',
      type: 'checkbox',
      checked: showVoiceText,
      click: () => {
        const next = !getShowVoiceStatusText()
        setShowVoiceStatusText(next)
        rebuildContextMenu()
        const window = getOverlayWindow()
        if (window && !window.isDestroyed()) {
          const wc = window.webContents
          if (wc && !wc.isDestroyed() && !wc.isCrashed()) {
            try {
              const payload: ShowVoiceStatusTextChangedEvent = { show: next }
              wc.send(IpcChannel.ShowVoiceStatusTextChanged, payload)
            } catch {
              // ignore
            }
          }
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Layout',
      submenu: [
        {
          label: 'Full HUD',
          type: 'radio',
          checked: getOverlayMode() === 'fullscreen',
          click: () => {
            setOverlayMode('fullscreen')
            showOverlay('tray')
            rebuildContextMenu()
          },
        },
        {
          label: 'Compact (bottom-right)',
          type: 'radio',
          checked: getOverlayMode() === 'compact',
          click: () => {
            setOverlayMode('compact')
            showOverlay('tray')
            rebuildContextMenu()
          },
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Settings…',
      enabled: false, // wired up in step 10
    },
    { type: 'separator' },
    {
      label: 'Quit Jarvis',
      accelerator: 'CommandOrControl+Q',
      click: () => {
        // Allow quit even though we suppressed window-all-closed.
        app.quit()
      },
    },
  ])
  tray.setContextMenu(contextMenu)
}

/** Allow other modules (e.g. the IPC handler for ToggleSilentMode from the UI)
 *  to re-render the tray when state changes. */
export function refreshTrayMenu(): void {
  rebuildContextMenu()
}

export function destroyTray(): void {
  if (tray && !tray.isDestroyed()) {
    tray.destroy()
  }
  tray = null
}
