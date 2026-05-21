import { useEffect, useRef } from 'react'

/**
 * Renderer-side audio playback for Edge Neural / ElevenLabs TTS.
 *
 * Subscribes to `jarvis:play-audio` events from the main process, plays the
 * supplied MP3 (or other audio) via an HTMLAudioElement, and reports
 * lifecycle events back so the main process's `SpeakHandle.done` promise
 * can resolve correctly.
 *
 * Only one playback runs at a time. A new `play-audio` event cancels any
 * previous playback. `jarvis:stop-audio` from main also cancels.
 */
export function useAudioPlayback(): void {
  // Track the currently-playing element + its id so cancellation works
  // regardless of which path (new play, explicit stop, error) triggered it.
  const activeRef = useRef<{ id: string; audio: HTMLAudioElement; url: string } | null>(
    null,
  )

  useEffect(() => {
    const cleanup = (): void => {
      const current = activeRef.current
      if (!current) return
      try {
        current.audio.pause()
        current.audio.src = ''
        current.audio.load()
      } catch {
        // ignore — element is already torn down
      }
      try {
        URL.revokeObjectURL(current.url)
      } catch {
        // ignore
      }
      activeRef.current = null
    }

    const offPlay = window.jarvis.onPlayAudio((req) => {
      // Cancel anything currently playing first.
      cleanup()

      // The IPC payload arrives as Uint8Array. Wrap it in a Blob with the
      // declared mime type and feed that to <audio> via an object URL.
      const blob = new Blob([req.data], { type: req.mimeType })
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      // Volume bump: Edge mixes a touch quieter than `say` on macOS.
      audio.volume = 1.0

      const onEnded = (): void => {
        if (activeRef.current?.id !== req.playbackId) return
        cleanup()
        window.jarvis.sendAudioEvent({ playbackId: req.playbackId, event: 'ended' })
      }

      const onError = (): void => {
        if (activeRef.current?.id !== req.playbackId) return
        const msg = audio.error?.message ?? 'Audio playback failed.'
        cleanup()
        window.jarvis.sendAudioEvent({
          playbackId: req.playbackId,
          event: 'error',
          error: msg,
        })
      }

      audio.addEventListener('ended', onEnded, { once: true })
      audio.addEventListener('error', onError, { once: true })

      activeRef.current = { id: req.playbackId, audio, url }

      audio
        .play()
        .then(() => {
          window.jarvis.sendAudioEvent({ playbackId: req.playbackId, event: 'started' })
        })
        .catch((err: unknown) => {
          // Autoplay was blocked or some other immediate failure.
          cleanup()
          window.jarvis.sendAudioEvent({
            playbackId: req.playbackId,
            event: 'error',
            error: err instanceof Error ? err.message : String(err),
          })
        })
    })

    const offStop = window.jarvis.onStopAudio((req) => {
      if (activeRef.current?.id !== req.playbackId) return
      cleanup()
      // Notify main that this playback is over so the SpeakHandle resolves.
      window.jarvis.sendAudioEvent({ playbackId: req.playbackId, event: 'ended' })
    })

    return () => {
      offPlay()
      offStop()
      cleanup()
    }
  }, [])
}
