import type { JarvisStatus } from '../hooks/useJarvis'
import type { VoiceState } from '../hooks/useVoice'

interface VoiceOrbProps {
  status: JarvisStatus
  voiceState: VoiceState
  /** Audio level 0–1 from the microphone, used to scale the orb's halo. */
  level?: number
  /** When true the orb shows a red pulse to indicate TTS is playing. */
  speaking?: boolean
}

/**
 * Visual voice-state indicator. Animates based on whether the assistant is
 * thinking (`status`), listening to the microphone (`voiceState`), or
 * speaking aloud (`speaking`). Microphone level drives a halo that scales
 * with the user's voice in real time.
 */
export function VoiceOrb({
  status,
  voiceState,
  level = 0,
  speaking = false,
}: VoiceOrbProps): JSX.Element {
  const isThinking = status === 'sending' || status === 'streaming'
  const isListening = voiceState === 'listening'
  const isTranscribing = voiceState === 'transcribing'

  // Outer ring colour reflects the dominant state in priority order:
  // speaking → listening → thinking → idle.
  const ringClass = speaking
    ? 'shadow-[0_0_24px_4px_rgba(239,68,68,0.55)] border-jarvis-danger/80'
    : isListening
      ? 'animate-orb-listen border-jarvis-accent/80'
      : isTranscribing
        ? 'border-jarvis-accent/60 shadow-[0_0_16px_2px_rgba(99,102,241,0.45)]'
        : isThinking
          ? 'animate-orb-listen border-jarvis-accent/70'
          : 'border-jarvis-border'

  const coreClass = speaking
    ? 'bg-jarvis-danger/30'
    : isListening || isThinking
      ? 'bg-jarvis-accent/30 animate-pulse-soft'
      : isTranscribing
        ? 'bg-jarvis-accent/20 animate-pulse'
        : 'bg-jarvis-surface'

  const haloScale = isListening ? 1 + level * 0.6 : 1
  const labelText = speaking
    ? 'speak'
    : isListening
      ? 'hear'
      : isTranscribing
        ? '…'
        : isThinking
          ? 'think'
          : 'idle'

  return (
    <div className="relative flex items-center justify-center" aria-hidden="true">
      {/* Live audio-level halo (only visible while listening). */}
      <div
        className="pointer-events-none absolute h-16 w-16 rounded-full bg-jarvis-accent/30 blur-md transition-transform duration-100"
        style={{
          transform: `scale(${haloScale})`,
          opacity: isListening ? Math.min(0.7, level + 0.15) : 0,
        }}
      />
      <div
        className={`relative h-16 w-16 rounded-full border-2 transition-colors duration-300 ${ringClass}`}
      >
        <div
          className={`h-full w-full rounded-full transition-colors duration-300 ${coreClass}`}
        />
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-jarvis-muted">
          {labelText}
        </span>
      </div>
    </div>
  )
}
