import { BrowserWindow, ipcMain } from 'electron'
import { IpcChannel } from '@shared/channels'
import type {
  ShowVoiceStatusTextChangedEvent,
  SilentModeChangedEvent,
  SpeakingStateEvent,
  ToggleListeningEvent,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '@shared/types'
import {
  getShowVoiceStatusText,
  getSilentMode,
  setShowVoiceStatusText,
  setSilentMode,
} from '../settings'
import { refreshTrayMenu } from '../tray'
import { transcribeBuffer } from '../voice/stt'
import { onSpeakingChange, stopSpeaking } from '../voice/tts'
import { pauseWakeWord, resumeWakeWord } from '../voice/wakeword'

function safeSend<T>(window: BrowserWindow | null, channel: string, payload: T): void {
  if (!window || window.isDestroyed()) return
  const wc = window.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return
  try {
    wc.send(channel, payload)
  } catch {
    // Renderer torn down between checks; ignore.
  }
}

export function registerVoiceIpc(getOverlayWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    IpcChannel.TranscribeAudio,
    async (_event, req: TranscribeAudioRequest): Promise<TranscribeAudioResponse> => {
      // Renderer mic is done; release the wake-word recorder before Whisper runs.
      pauseWakeWord()
      try {
        const buffer = Buffer.from(req.audio)
        const { text } = await transcribeBuffer({
          buffer,
          mimeType: req.mimeType,
          language: req.language,
        })
        return { text }
      } finally {
        resumeWakeWord()
      }
    },
  )

  ipcMain.on(IpcChannel.StopSpeaking, () => {
    stopSpeaking()
  })

  ipcMain.handle(IpcChannel.ToggleSilentMode, (): boolean => {
    const next = !getSilentMode()
    setSilentMode(next)
    if (next) stopSpeaking()
    refreshTrayMenu()
    const payload: SilentModeChangedEvent = { silent: next }
    safeSend(getOverlayWindow(), IpcChannel.SilentModeChanged, payload)
    return next
  })

  ipcMain.handle(IpcChannel.GetShowVoiceStatusText, (): boolean => getShowVoiceStatusText())

  ipcMain.handle(IpcChannel.ToggleShowVoiceStatusText, (): boolean => {
    const next = !getShowVoiceStatusText()
    setShowVoiceStatusText(next)
    refreshTrayMenu()
    const payload: ShowVoiceStatusTextChangedEvent = { show: next }
    safeSend(getOverlayWindow(), IpcChannel.ShowVoiceStatusTextChanged, payload)
    return next
  })

  // Fan TTS state changes out to the renderer so the orb / mute icon can react.
  onSpeakingChange((speaking) => {
    if (speaking) pauseWakeWord()
    else resumeWakeWord()
    const payload: SpeakingStateEvent = { speaking }
    safeSend(getOverlayWindow(), IpcChannel.SpeakingState, payload)
  })

  ipcMain.on(IpcChannel.VoiceCaptureEnded, () => {
    resumeWakeWord()
  })

  // Push the initial silent-mode value to the renderer on subscription.
  // The renderer asks for this implicitly by mounting; we emit on overlay
  // visibility transitions handled in window.ts.
}

export function emitInitialSilentMode(
  windowGetter: () => BrowserWindow | null,
): void {
  const payload: SilentModeChangedEvent = { silent: getSilentMode() }
  safeSend(windowGetter(), IpcChannel.SilentModeChanged, payload)
}

export function emitInitialShowVoiceStatusText(
  windowGetter: () => BrowserWindow | null,
): void {
  const payload: ShowVoiceStatusTextChangedEvent = { show: getShowVoiceStatusText() }
  safeSend(windowGetter(), IpcChannel.ShowVoiceStatusTextChanged, payload)
}

/** Push persisted voice UI settings to the renderer on first paint. */
export function emitInitialOverlaySettings(
  windowGetter: () => BrowserWindow | null,
): void {
  emitInitialSilentMode(windowGetter)
  emitInitialShowVoiceStatusText(windowGetter)
}

/**
 * Signal the renderer to start/stop listening. Used by the push-to-talk
 * hotkey and (in step 9) the wake word detector.
 */
export function emitToggleListening(
  windowGetter: () => BrowserWindow | null,
  source: ToggleListeningEvent['source'],
): void {
  // Avoid fighting the renderer's getUserMedia stream for the same mic.
  pauseWakeWord()
  const window = windowGetter()
  if (!window || window.isDestroyed()) return
  const wc = window.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return
  const payload: ToggleListeningEvent = { source }
  try {
    wc.send(IpcChannel.ToggleListening, payload)
  } catch {
    // Renderer torn down; ignore.
  }
}
