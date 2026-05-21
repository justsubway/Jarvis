import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * High-level state of the microphone subsystem. Drives the orb animation,
 * mic-button icon, and conversation-input placeholder.
 */
export type VoiceState =
  | 'idle'
  | 'requesting-permission'
  | 'listening'
  | 'transcribing'
  | 'error'

export interface UseVoiceOptions {
  /** Called once the audio is fully transcribed. */
  onTranscript: (text: string) => void
  /** ms of continuous silence below `silenceThreshold` before auto-stopping. */
  silenceMs?: number
  /** RMS amplitude threshold (0–1) below which audio is considered silence. */
  silenceThreshold?: number
  /** Hard cap on recording length, in ms. */
  maxDurationMs?: number
  /** ISO-639-1 language hint passed to Whisper. */
  language?: string
}

export interface UseVoiceResult {
  state: VoiceState
  /** Most recent error message, if any. */
  error: string | null
  /** Live audio level (0–1), useful for animating the voice orb. */
  level: number
  start: () => Promise<void>
  stop: () => Promise<void>
  toggle: () => Promise<void>
}

/** Picks the first MIME type the platform's MediaRecorder actually supports.
 *  Whisper accepts all of these. */
function pickMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ]
  for (const t of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) {
      return t
    }
  }
  return 'audio/webm'
}

/** Tiny RMS calculator over a Float32 time-domain frame. */
function rms(samples: Float32Array): number {
  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    sum += s * s
  }
  return Math.sqrt(sum / samples.length)
}

/**
 * Renderer-side microphone capture, voice activity detection, and Whisper
 * round-trip. Audio never leaves the renderer process except as a single
 * ArrayBuffer payload to `window.jarvis.transcribeAudio` once recording stops.
 */
export function useVoice(options: UseVoiceOptions): UseVoiceResult {
  const {
    onTranscript,
    silenceMs = 1500,
    silenceThreshold = 0.012,
    maxDurationMs = 30_000,
    language = 'en',
  } = options

  const [state, setState] = useState<VoiceState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [level, setLevel] = useState(0)

  // Refs hold the live capture pipeline; they survive re-renders without
  // re-running React effects.
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const mimeTypeRef = useRef<string>('audio/webm')
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const vadRafRef = useRef<number | null>(null)
  const lastVoiceAtRef = useRef<number>(0)
  const startedAtRef = useRef<number>(0)
  const maxDurationTimerRef = useRef<number | null>(null)
  const stoppingRef = useRef<boolean>(false)

  const tearDown = useCallback(() => {
    if (vadRafRef.current !== null) {
      cancelAnimationFrame(vadRafRef.current)
      vadRafRef.current = null
    }
    if (maxDurationTimerRef.current !== null) {
      window.clearTimeout(maxDurationTimerRef.current)
      maxDurationTimerRef.current = null
    }
    try {
      analyserRef.current?.disconnect()
    } catch {
      // ignore
    }
    analyserRef.current = null
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close()
    }
    audioCtxRef.current = null
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    recorderRef.current = null
    setLevel(0)
  }, [])

  const stop = useCallback(async (): Promise<void> => {
    if (stoppingRef.current) return
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') {
      // Nothing to stop; ensure we're back at idle.
      tearDown()
      setState('idle')
      window.jarvis.notifyVoiceCaptureEnded()
      return
    }
    stoppingRef.current = true
    // The 'stop' handler set up in start() will pick up the chunks and call
    // through to transcription.
    recorder.stop()
  }, [tearDown])

  const start = useCallback(async (): Promise<void> => {
    if (state === 'listening' || state === 'requesting-permission' || state === 'transcribing') {
      return
    }
    setError(null)
    setState('requesting-permission')

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone access was denied. Enable it in System Settings → Privacy → Microphone.'
          : err instanceof Error
            ? err.message
            : 'Could not access the microphone.'
      setError(message)
      setState('error')
      return
    }

    streamRef.current = stream
    const mimeType = pickMimeType()
    mimeTypeRef.current = mimeType
    const recorder = new MediaRecorder(stream, { mimeType })
    recorderRef.current = recorder
    chunksRef.current = []

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data)
      }
    }

    recorder.onstop = async () => {
      // Snapshot and clear refs before async work so a new recording can
      // start cleanly if the user re-triggers immediately.
      const collected = chunksRef.current.slice()
      chunksRef.current = []
      tearDown()
      stoppingRef.current = false

      if (collected.length === 0) {
        setState('idle')
        window.jarvis.notifyVoiceCaptureEnded()
        return
      }

      setState('transcribing')
      try {
        const blob = new Blob(collected, { type: mimeType })
        const arrayBuffer = await blob.arrayBuffer()
        const result = await window.jarvis.transcribeAudio({
          audio: arrayBuffer,
          mimeType,
          language,
        })
        const text = result.text?.trim() ?? ''
        if (text.length > 0) {
          onTranscript(text)
        }
        setState('idle')
        window.jarvis.notifyVoiceCaptureEnded()
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setState('error')
        window.jarvis.notifyVoiceCaptureEnded()
      }
    }

    // Web Audio: hook an analyser into the same stream for VAD + level metering.
    const audioCtx = new AudioContext()
    audioCtxRef.current = audioCtx
    const source = audioCtx.createMediaStreamSource(stream)
    const analyser = audioCtx.createAnalyser()
    analyser.fftSize = 1024
    source.connect(analyser)
    analyserRef.current = analyser

    const sampleBuffer = new Float32Array(analyser.fftSize)
    startedAtRef.current = performance.now()
    lastVoiceAtRef.current = startedAtRef.current

    const tick = (): void => {
      const analyserNow = analyserRef.current
      const recorderNow = recorderRef.current
      if (!analyserNow || !recorderNow || recorderNow.state !== 'recording') return

      analyserNow.getFloatTimeDomainData(sampleBuffer)
      const amplitude = rms(sampleBuffer)
      // Normalise to 0–1 with a generous ceiling so quiet speech still
      // lights up the orb.
      setLevel(Math.min(1, amplitude * 6))

      const now = performance.now()
      if (amplitude >= silenceThreshold) {
        lastVoiceAtRef.current = now
      }
      const silentFor = now - lastVoiceAtRef.current
      const speechDuration = now - startedAtRef.current

      // Only allow silence-based auto-stop *after* the user has actually
      // made some sound — otherwise a slow-to-talk user gets cut off
      // before they start.
      const hasSpoken = lastVoiceAtRef.current > startedAtRef.current + 250
      if (hasSpoken && silentFor >= silenceMs) {
        void stop()
        return
      }
      if (speechDuration >= maxDurationMs) {
        void stop()
        return
      }

      vadRafRef.current = requestAnimationFrame(tick)
    }

    recorder.start(250 /* ms timeslice */)
    setState('listening')
    vadRafRef.current = requestAnimationFrame(tick)

    // Hard ceiling timer as a belt-and-braces to the rAF check above.
    maxDurationTimerRef.current = window.setTimeout(() => {
      void stop()
    }, maxDurationMs + 500)
  }, [language, maxDurationMs, onTranscript, silenceMs, silenceThreshold, state, stop, tearDown])

  const toggle = useCallback(async (): Promise<void> => {
    if (state === 'listening') {
      await stop()
    } else if (state === 'idle' || state === 'error') {
      await start()
    }
  }, [start, state, stop])

  // Listen for main-process toggle requests (push-to-talk hotkey, wake word).
  useEffect(() => {
    const off = window.jarvis.onToggleListening(() => {
      void toggle()
    })
    return off
  }, [toggle])

  // Tear down on unmount to release the mic.
  useEffect(() => {
    return () => {
      tearDown()
    }
  }, [tearDown])

  return { state, error, level, start, stop, toggle }
}
