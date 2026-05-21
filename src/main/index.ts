import 'onnxruntime-node'
import { app, globalShortcut } from 'electron'
import { config as loadDotenv } from 'dotenv'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerChatIpc } from './ipc/chat'
import { registerMemoryIpc } from './ipc/memory'
import { registerOverlayIpc } from './ipc/overlay'
import {
  emitInitialOverlaySettings,
  emitToggleListening,
  registerVoiceIpc,
} from './ipc/voice'
import { closeDb, getDb } from './memory/db'
import { warmUpEmbedder } from './memory/vector'
import { registerSystemStats, stopSystemStats } from './system-stats'
import { registerAllTools } from './tools'
import { createTray, destroyTray } from './tray'
import { registerTtsIpc } from './voice/tts'
import { startWakeWord } from './voice/wakeword'
import {
  createOverlayWindow,
  getOverlayWindow,
  hideOverlay,
  showOverlay,
  toggleOverlay,
  toggleOverlayMode,
} from './window'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

// ---------------------------------------------------------------------------
// Harden the main process against broken stdout/stderr pipes.
//
// Symptom: during `npm run dev` or any time the parent terminal closes its
// end of the pipe, Electron's own `console.warn` calls (e.g. when sending IPC
// to a destroyed renderer) throw `EIO`/`EPIPE` and crash the whole app.
//
// Mitigation: silently swallow write errors on stdout/stderr, and convert the
// same codes to no-ops if they ever bubble to `uncaughtException`.
// ---------------------------------------------------------------------------
const swallowPipeError = (err: NodeJS.ErrnoException): void => {
  if (err.code === 'EIO' || err.code === 'EPIPE') return
  // Anything else is a real problem; rethrow so it surfaces in the logs.
  throw err
}
process.stdout.on('error', swallowPipeError)
process.stderr.on('error', swallowPipeError)
process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
  if (err && (err.code === 'EIO' || err.code === 'EPIPE')) return
  // For real exceptions, write to stderr defensively — but don't let a
  // failure here cascade into another uncaughtException.
  try {
    process.stderr.write(`[jarvis] uncaught exception: ${err?.stack ?? err}\n`)
  } catch {
    // ignore
  }
})

// Load .env from the project root in dev. In production the user supplies
// credentials through the Settings panel (step 10), persisted via electron-store.
if (!app.isPackaged) {
  loadDotenv({ path: join(__dirname, '../../.env') })
}

/**
 * Default toggle hotkey. `Cmd+Space` is reserved by Spotlight on macOS, and
 * `Win+Space` is reserved by the IME switcher on Windows, so we use
 * Shift+Space as the modifier the user is unlikely to have bound elsewhere.
 * Step 10 will make this configurable via the settings panel.
 */
const DEFAULT_HOTKEY = 'CommandOrControl+Shift+Space'

/**
 * Push-to-talk hotkey: shows the overlay (if hidden) and signals the renderer
 * to toggle microphone capture. Tap once to start listening, tap again — or
 * wait for the 1.5 s silence detector — to stop. Configurable in step 10.
 */
const DEFAULT_PTT_HOTKEY = 'CommandOrControl+Shift+L'

/** Toggle between Full HUD and Compact overlay modes. */
const DEFAULT_LAYOUT_HOTKEY = 'CommandOrControl+Shift+H'

// Ensure only one instance of Jarvis runs at a time. The second launch focuses
// the existing overlay instead of spinning up a new process.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  // eslint-disable-next-line no-console
  console.warn(
    '[jarvis] Another Jarvis instance is already running — this process will exit.\n' +
      '  • Use the tray icon or ⌘⇧Space on the running copy.\n' +
      '  • Or stop stale processes: pkill -f "Jarvis/node_modules/electron"',
  )
  app.quit()
} else {
  app.on('second-instance', () => {
    // eslint-disable-next-line no-console
    console.log('[jarvis] Second launch detected — focusing the existing overlay.')
    const window = getOverlayWindow()
    if (window) {
      showOverlay('programmatic')
    }
  })
}

app.whenReady().then(() => {
  // On macOS, hide the dock icon — Jarvis lives in the menu bar.
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide()
  }

  const preloadPath = join(__dirname, '../preload/index.cjs')
  const window = createOverlayWindow(preloadPath)
  createTray()
  registerAllTools()
  registerChatIpc(() => getOverlayWindow())
  registerVoiceIpc(() => getOverlayWindow())
  registerMemoryIpc()
  registerOverlayIpc()
  registerTtsIpc(() => getOverlayWindow())
  registerSystemStats(() => getOverlayWindow())

  // Eagerly open the SQLite DB so any native-binding issue surfaces at boot
  // (with a fresh log) rather than on the first user message.
  try {
    getDb()
    // eslint-disable-next-line no-console
    console.log('[jarvis] SQLite memory store ready.')
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(
      `[jarvis] SQLite init failed; memory features disabled: ${
        err instanceof Error ? err.message : String(err)
      }`,
    )
  }

  // Load the memory embedder after wake-word ONNX init. Both use onnxruntime-node;
  // starting them in parallel caused a version clash (transformers pins 1.24.x).

  // Push the current silent-mode setting to the renderer as soon as it loads
  // so the UI mute icon reflects reality from frame zero.
  window.webContents.once('did-finish-load', () => {
    emitInitialOverlaySettings(() => getOverlayWindow())
  })

  const registered = globalShortcut.register(DEFAULT_HOTKEY, () => {
    toggleOverlay('hotkey')
  })

  if (!registered) {
    // eslint-disable-next-line no-console
    console.warn(`[jarvis] Failed to register hotkey ${DEFAULT_HOTKEY}. ` +
      'Another application may have claimed it. Use the tray icon to open the overlay.')
  }

  const pttRegistered = globalShortcut.register(DEFAULT_PTT_HOTKEY, () => {
    // Make sure the overlay is visible so the user gets visual feedback that
    // recording started; the renderer's voice hook does the actual capture.
    showOverlay('hotkey')
    emitToggleListening(() => getOverlayWindow(), 'hotkey')
  })

  if (!pttRegistered) {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Failed to register push-to-talk hotkey ${DEFAULT_PTT_HOTKEY}. ` +
        'You can still use the microphone button in the overlay.',
    )
  }

  const layoutRegistered = globalShortcut.register(DEFAULT_LAYOUT_HOTKEY, () => {
    toggleOverlayMode()
    showOverlay('hotkey')
  })

  if (!layoutRegistered) {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Failed to register layout hotkey ${DEFAULT_LAYOUT_HOTKEY}. ` +
        'Use the tray menu under Layout instead.',
    )
  }

  const escapeRegistered = globalShortcut.register('Escape', () => {
    const overlay = getOverlayWindow()
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      hideOverlay('escape')
    }
  })

  if (!escapeRegistered) {
    // eslint-disable-next-line no-console
    console.warn('[jarvis] Failed to register Escape to dismiss overlay.')
  }

  // Always-on "hey jarvis" via OpenWakeWord (offline ONNX + PvRecorder).
  void startWakeWord(() => {
    showOverlay('hotkey')
    emitToggleListening(() => getOverlayWindow(), 'wake-word')
  }).finally(() => {
    warmUpEmbedder()
  })

  // eslint-disable-next-line no-console
  console.log('[jarvis] Ready. Press ⌘⇧Space to open the overlay.')
}).catch((err) => {
  // eslint-disable-next-line no-console
  console.error(
    `[jarvis] Startup failed: ${err instanceof Error ? err.stack ?? err.message : String(err)}`,
  )
  app.quit()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  destroyTray()
  stopSystemStats()
  closeDb()
})

// Keep the app alive when the overlay is hidden — Jarvis is tray-resident.
app.on('window-all-closed', (event: Electron.Event) => {
  event.preventDefault()
})

app.on('activate', () => {
  if (!getOverlayWindow()) {
    const preloadPath = join(__dirname, '../preload/index.cjs')
    createOverlayWindow(preloadPath)
  }
})
