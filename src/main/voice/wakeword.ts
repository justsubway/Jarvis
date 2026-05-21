import { app } from 'electron'
import { PvRecorder } from '@picovoice/pvrecorder-node'
import { getWakeWordEnabled } from '../settings'
import { ensureWakeModels } from './wake-models'
import {
  CHUNK_SAMPLES,
  createOpenWakeWordSessions,
  OpenWakeWordEngine,
  SAMPLE_RATE,
} from './openwakeword-engine'

/**
 * Always-on "hey jarvis" detection via OpenWakeWord + Picovoice PvRecorder.
 *
 * Audio is captured in the main process at 16 kHz mono (1280-sample frames).
 * ONNX models (mel → embedding → hey_jarvis) run locally — no API keys.
 *
 * The recorder is paused while the overlay is dictating (renderer mic) or
 * while TTS is playing, to avoid fighting for the same microphone.
 */

const DETECTION_COOLDOWN_MS = 3_000
const DEFAULT_THRESHOLD = 0.5

let detectListener: (() => void) | null = null
let engine: OpenWakeWordEngine | null = null
let recorder: PvRecorder | null = null
let listenLoopActive = false
let paused = false
let lastDetectionAt = 0

export function setWakeWordListener(handler: () => void): void {
  detectListener = handler
}

export function isWakeWordRunning(): boolean {
  return listenLoopActive && !paused
}

export function fireWakeWordForTesting(): void {
  detectListener?.()
}

/** Pause mic capture (overlay dictation / TTS). */
export function pauseWakeWord(): void {
  paused = true
  try {
    if (recorder?.isRecording) recorder.stop()
  } catch {
    // ignore
  }
}

/** Resume after overlay dictation or TTS finishes. */
export function resumeWakeWord(): void {
  if (!listenLoopActive || !recorder) return
  paused = false
  try {
    if (!recorder.isRecording) recorder.start()
  } catch {
    // ignore
  }
}

export async function startWakeWord(onDetect: () => void): Promise<void> {
  setWakeWordListener(onDetect)

  if (!getWakeWordEnabled()) {
    // eslint-disable-next-line no-console
    console.log('[jarvis] Wake-word listener disabled in settings; skipping.')
    return
  }

  try {
    const paths = await ensureWakeModels()
    const sessions = await createOpenWakeWordSessions(paths)
    const threshold =
      Number(process.env['JARVIS_WAKE_THRESHOLD']) || DEFAULT_THRESHOLD
    engine = new OpenWakeWordEngine(sessions, {
      threshold,
      patienceFrames: 2,
    })
    await engine.warmUp()

    recorder = new PvRecorder(CHUNK_SAMPLES, -1, 50)
    // eslint-disable-next-line no-console
    console.log(
      `[jarvis] Wake-word listening for "hey jarvis" (${SAMPLE_RATE} Hz, ` +
        `device: ${recorder.getSelectedDevice()}, threshold ${threshold}).`,
    )

    recorder.start()
    listenLoopActive = true
    paused = false
    void runListenLoop()
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Wake-word engine failed to start: ${
        err instanceof Error ? err.message : String(err)
      }. Use ⌘⇧L or the tray menu to talk to Jarvis.`,
    )
    stopWakeWord()
  }
}

export function stopWakeWord(): void {
  listenLoopActive = false
  paused = false
  try {
    if (recorder?.isRecording) recorder.stop()
    recorder?.release()
  } catch {
    // ignore
  }
  recorder = null
  engine = null
}

async function runListenLoop(): Promise<void> {
  while (listenLoopActive && recorder) {
    try {
      if (paused) {
        await sleep(100)
        continue
      }

      const frame = await recorder.read()
      if (!engine || frame.length === 0) continue

      const detected = await engine.processAudio(frame)
      if (!detected) continue

      const now = Date.now()
      if (now - lastDetectionAt < DETECTION_COOLDOWN_MS) continue
      lastDetectionAt = now

      // eslint-disable-next-line no-console
      console.log('[jarvis] Wake phrase detected ("hey jarvis").')
      pauseWakeWord()
      detectListener?.()
    } catch (err) {
      if (!listenLoopActive) break
      // eslint-disable-next-line no-console
      console.warn(
        `[jarvis] Wake-word read error: ${err instanceof Error ? err.message : String(err)}`,
      )
      await sleep(250)
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

app.on('will-quit', () => {
  stopWakeWord()
})
