import { BrowserWindow, ipcMain } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { IpcChannel } from '@shared/channels'
import type {
  AudioEventPayload,
  PlayAudioRequest,
  StopAudioRequest,
} from '@shared/types'
import {
  getElevenLabsApiKey,
  getElevenLabsVoiceId,
  getEdgeVoice,
  getSilentMode,
  getTtsProvider,
} from '../settings'
import { synthesiseWithEdge } from './tts-edge'

/**
 * Text-to-speech with provider selection:
 *
 *   1. **Edge Neural** (`en-GB-RyanNeural` etc.) — primary, free, network.
 *      Synthesised in main, played via HTMLAudioElement in the renderer.
 *   2. **System TTS** (`say`/SAPI/`spd-say`) — offline fallback when Edge
 *      fails or the user pins the provider to "system".
 *   3. **ElevenLabs** — scaffolded; transparently falls back to Edge for now.
 *
 * All providers return a `SpeakHandle` so callers don't need to special-case
 * any of them.
 */

export type TtsProvider = 'edge' | 'elevenlabs' | 'system' | 'silent'

export interface SpeakHandle {
  provider: TtsProvider
  done: Promise<void>
  stop: () => void
}

let activeHandle: SpeakHandle | null = null
type SpeakingListener = (speaking: boolean) => void
const listeners = new Set<SpeakingListener>()

function notify(speaking: boolean): void {
  for (const l of listeners) {
    try {
      l(speaking)
    } catch {
      // Listener errors must not affect TTS flow.
    }
  }
}

export function onSpeakingChange(listener: SpeakingListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function isSpeaking(): boolean {
  return activeHandle !== null
}

export function stopSpeaking(): void {
  activeHandle?.stop()
}

/**
 * Wire renderer-side audio playback lifecycle. Call once from main on app
 * startup with a getter for the active overlay window.
 */
let getOverlayWindow: () => BrowserWindow | null = () => null

const playbackListeners = new Map<
  string,
  (event: AudioEventPayload['event'], error?: string) => void
>()

export function registerTtsIpc(windowGetter: () => BrowserWindow | null): void {
  getOverlayWindow = windowGetter
  ipcMain.on(IpcChannel.AudioEvent, (_e, payload: AudioEventPayload) => {
    const listener = playbackListeners.get(payload.playbackId)
    if (!listener) return
    listener(payload.event, payload.error)
  })
}

/** Speak `text` aloud. Returns a handle immediately; playback runs in the
 *  background. Silent mode short-circuits to a no-op handle. */
export function speak(text: string): SpeakHandle {
  const trimmed = text.trim()
  if (trimmed.length === 0 || getSilentMode()) return makeSilentHandle()

  stopSpeaking()

  const provider = pickProvider()
  const handle = startProvider(provider, trimmed)
  activeHandle = handle
  notify(true)
  handle.done.finally(() => {
    if (activeHandle === handle) {
      activeHandle = null
      notify(false)
    }
  })
  return handle
}

function pickProvider(): Exclude<TtsProvider, 'silent'> {
  const explicit = getTtsProvider()
  if (explicit === 'system') return 'system'
  if (explicit === 'elevenlabs' && getElevenLabsApiKey()) return 'elevenlabs'
  if (explicit === 'edge') return 'edge'
  // 'auto' fallback chain.
  if (getElevenLabsApiKey()) return 'elevenlabs'
  return 'edge'
}

function startProvider(provider: TtsProvider, text: string): SpeakHandle {
  if (provider === 'edge') {
    return speakEdge(text)
  }
  if (provider === 'elevenlabs') {
    return speakElevenLabs(text)
  }
  return speakSystem(text)
}

// ----------------------------------------------------------------------------
// Edge Neural — main synthesises, renderer plays
// ----------------------------------------------------------------------------

function speakEdge(text: string): SpeakHandle {
  const playbackId = randomUUID()
  const abortController = new AbortController()
  let resolveDone: () => void = () => {}
  let stopped = false

  const done = new Promise<void>((resolve) => {
    resolveDone = resolve
  })

  // Subscribe to lifecycle events from the renderer for this playback id.
  // If renderer playback fails (common: CSP blocked blob: URLs before we
  // added media-src), fall back to offline `say` so Jarvis is never silent.
  let fellBackToSystem = false

  playbackListeners.set(playbackId, (event, error) => {
    if (event === 'ended') {
      playbackListeners.delete(playbackId)
      resolveDone()
      return
    }
    if (event === 'error') {
      if (error) {
        // eslint-disable-next-line no-console
        console.warn(`[jarvis] Audio playback error: ${error}`)
      }
      playbackListeners.delete(playbackId)
      if (!stopped && !fellBackToSystem) {
        fellBackToSystem = true
        // eslint-disable-next-line no-console
        console.warn('[jarvis] Falling back to system voice (say).')
        const fallback = speakSystem(text)
        fallback.done.finally(resolveDone)
        return
      }
      resolveDone()
    }
  })

  void (async () => {
    let mp3: Buffer
    try {
      mp3 = await synthesiseWithEdge(text, {
        voice: getEdgeVoice(),
        signal: abortController.signal,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      // Don't log AbortErrors — those are us deliberately cancelling.
      if (!(err instanceof Error && err.name === 'AbortError')) {
        // eslint-disable-next-line no-console
        console.warn(
          `[jarvis] Edge TTS synthesis failed (falling back to system voice): ${message}`,
        )
      }
      playbackListeners.delete(playbackId)
      // Fall back to system voice so the assistant is never silent — unless
      // we were explicitly stopped, in which case stay quiet.
      if (!stopped) {
        const fallback = speakSystem(text)
        // Chain the fallback's lifecycle into ours.
        fallback.done.finally(resolveDone)
        return
      }
      resolveDone()
      return
    }

    if (stopped || mp3.byteLength === 0) {
      resolveDone()
      return
    }

    const win = getOverlayWindow()
    if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) {
      // No window to play through. Fall back to system audio.
      playbackListeners.delete(playbackId)
      const fallback = speakSystem(text)
      fallback.done.finally(resolveDone)
      return
    }

    const payload: PlayAudioRequest = {
      playbackId,
      mimeType: 'audio/mpeg',
      // electron serialises Buffer → Uint8Array for renderers.
      data: new Uint8Array(mp3.buffer, mp3.byteOffset, mp3.byteLength),
    }
    try {
      win.webContents.send(IpcChannel.PlayAudio, payload)
    } catch (err) {
      playbackListeners.delete(playbackId)
      // eslint-disable-next-line no-console
      console.warn(
        `[jarvis] Failed to forward audio to renderer: ${err instanceof Error ? err.message : String(err)}`,
      )
      resolveDone()
    }
  })()

  return {
    provider: 'edge',
    done,
    stop: (): void => {
      if (stopped) return
      stopped = true
      abortController.abort()
      const win = getOverlayWindow()
      if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        try {
          const stopReq: StopAudioRequest = { playbackId }
          win.webContents.send(IpcChannel.StopAudio, stopReq)
        } catch {
          // Renderer already torn down — fine.
        }
      }
      playbackListeners.delete(playbackId)
      resolveDone()
    },
  }
}

// ----------------------------------------------------------------------------
// System TTS (offline fallback)
// ----------------------------------------------------------------------------

function speakSystem(text: string): SpeakHandle {
  let resolve: () => void = () => {}
  const done = new Promise<void>((r) => {
    resolve = r
  })
  let child: ChildProcess | null = null
  let stopped = false

  try {
    if (process.platform === 'darwin') {
      // The `say` binary takes text via stdin to avoid argv length limits.
      // `-v Daniel` uses the British male voice (auto-upgrades to the
      // Premium/Enhanced variant if installed).
      const voice = process.env.JARVIS_SAY_VOICE?.trim() || 'Daniel'
      child = spawn('say', ['-v', voice, '-r', '185'], {
        stdio: ['pipe', 'ignore', 'ignore'],
      })
      child.stdin?.write(text)
      child.stdin?.end()
    } else if (process.platform === 'win32') {
      const script =
        'Add-Type -AssemblyName System.Speech; ' +
        '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
        '$s.Speak([Console]::In.ReadToEnd())'
      child = spawn('powershell.exe', ['-NoProfile', '-Command', script], {
        stdio: ['pipe', 'ignore', 'ignore'],
      })
      child.stdin?.write(text)
      child.stdin?.end()
    } else {
      child = spawn('spd-say', ['-w', text], { stdio: ['ignore', 'ignore', 'ignore'] })
    }
  } catch {
    resolve()
    return { provider: 'system', done, stop: () => undefined }
  }

  child.on('exit', () => resolve())
  child.on('error', () => resolve())

  return {
    provider: 'system',
    done,
    stop: (): void => {
      if (stopped) return
      stopped = true
      try {
        child?.kill('SIGTERM')
      } catch {
        // ignore
      }
      resolve()
    },
  }
}

// ----------------------------------------------------------------------------
// ElevenLabs (still inactive — falls back to Edge until properly wired)
// ----------------------------------------------------------------------------

function speakElevenLabs(text: string): SpeakHandle {
  // eslint-disable-next-line no-console
  console.log(
    `[jarvis] ElevenLabs voice ${getElevenLabsVoiceId()} requested but the ` +
      'streaming player is not implemented yet; falling back to Edge Neural TTS.',
  )
  return speakEdge(text)
}

// ----------------------------------------------------------------------------
// Silent handle
// ----------------------------------------------------------------------------

function makeSilentHandle(): SpeakHandle {
  return {
    provider: 'silent',
    done: Promise.resolve(),
    stop: () => undefined,
  }
}
