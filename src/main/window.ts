import { app, BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IpcChannel } from '@shared/channels'
import type { OverlayVisibilityEvent, OverlayMode, OverlayModeEvent } from '@shared/types'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

/**
 * The overlay can render in two modes:
 *
 *   - **fullscreen** — covers the entire display with a backdrop-blurred HUD.
 *                      Default. Feels like Iron Man's interface.
 *   - **compact**    — small card anchored to the bottom-right. Less visually
 *                      dominant for quick utility use.
 *
 * The renderer is told which mode is active via `OverlayModeEvent` so it can
 * pick the right layout. The window itself is also resized/repositioned to
 * match: a full-screen window for HUD mode, a small bottom-right window for
 * compact mode.
 */

const COMPACT_WIDTH = 480
const COMPACT_HEIGHT = 560
const EDGE_MARGIN = 24

let overlayWindow: BrowserWindow | null = null
let currentMode: OverlayMode = 'fullscreen'

export function getOverlayWindow(): BrowserWindow | null {
  return overlayWindow
}

export function getOverlayMode(): OverlayMode {
  return currentMode
}

function getDisplay(): Electron.Display {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
}

function computeCompactBounds(): { x: number; y: number; width: number; height: number } {
  const { workArea } = getDisplay()
  return {
    x: Math.round(workArea.x + workArea.width - COMPACT_WIDTH - EDGE_MARGIN),
    y: Math.round(workArea.y + workArea.height - COMPACT_HEIGHT - EDGE_MARGIN),
    width: COMPACT_WIDTH,
    height: COMPACT_HEIGHT,
  }
}

function computeFullscreenBounds(): { x: number; y: number; width: number; height: number } {
  const { workArea } = getDisplay()
  return { x: workArea.x, y: workArea.y, width: workArea.width, height: workArea.height }
}

export function createOverlayWindow(preloadPath: string): BrowserWindow {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow
  }

  // Boot in fullscreen by default — the new HUD is the headline feature.
  const bounds = computeFullscreenBounds()

  overlayWindow = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    roundedCorners: false,
    backgroundColor: '#00000000',
    // No vibrancy in fullscreen — the renderer paints its own backdrop blur
    // via `backdrop-filter` for finer control over the look.
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  overlayWindow.setAlwaysOnTop(true, 'floating', 1)
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  overlayWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  overlayWindow.on('close', (event) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      event.preventDefault()
      overlayWindow.hide()
      emitVisibility(false, 'programmatic')
    }
  })

  // Click-outside-to-dismiss only applies in compact mode. In fullscreen mode
  // the user already has a backdrop to click; otherwise the window covers
  // the whole screen and "outside the overlay" doesn't really exist.
  overlayWindow.on('blur', () => {
    if (!overlayWindow || !overlayWindow.isVisible()) return
    if (currentMode === 'compact') {
      overlayWindow.hide()
      emitVisibility(false, 'blur')
    }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void overlayWindow.loadURL(devUrl)
  } else {
    void overlayWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Push the initial mode to the renderer once it's ready.
  overlayWindow.webContents.once('did-finish-load', () => {
    emitMode(currentMode)
  })

  return overlayWindow
}

function emitVisibility(visible: boolean, reason: OverlayVisibilityEvent['reason']): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const wc = overlayWindow.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return
  const payload: OverlayVisibilityEvent = { visible, reason }
  try {
    wc.send(IpcChannel.OverlayVisibility, payload)
  } catch {
    // Renderer mid-teardown; ignore.
  }
}

function emitMode(mode: OverlayMode): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const wc = overlayWindow.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return
  const payload: OverlayModeEvent = { mode }
  try {
    wc.send(IpcChannel.OverlayMode, payload)
  } catch {
    // ignore
  }
}

function applyBoundsForMode(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  const bounds = currentMode === 'fullscreen' ? computeFullscreenBounds() : computeCompactBounds()
  overlayWindow.setBounds(bounds, false)
}

export function setOverlayMode(mode: OverlayMode): void {
  if (mode === currentMode) return
  currentMode = mode
  applyBoundsForMode()
  emitMode(mode)
}

export function toggleOverlayMode(): OverlayMode {
  setOverlayMode(currentMode === 'fullscreen' ? 'compact' : 'fullscreen')
  return currentMode
}

export function showOverlay(reason: OverlayVisibilityEvent['reason']): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  // Re-anchor each time so the overlay always lands on whichever monitor
  // currently holds the cursor.
  applyBoundsForMode()
  // macOS: steal focus from the foreground app so a transparent fullscreen
  // window actually paints and receives keyboard input.
  if (process.platform === 'darwin') {
    app.focus({ steal: true })
  }
  overlayWindow.setAlwaysOnTop(true, 'floating', 1)
  overlayWindow.show()
  overlayWindow.focus()
  emitVisibility(true, reason)
}

export function hideOverlay(reason: OverlayVisibilityEvent['reason']): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  if (!overlayWindow.isVisible()) return
  overlayWindow.hide()
  emitVisibility(false, reason)
}

export function toggleOverlay(reason: OverlayVisibilityEvent['reason']): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  if (overlayWindow.isVisible()) {
    hideOverlay(reason)
  } else {
    showOverlay(reason)
  }
}
