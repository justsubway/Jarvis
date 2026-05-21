import type { JarvisStatus } from '../../hooks/useJarvis'
import type { VoiceState } from '../../hooks/useVoice'

interface ReactorOrbProps {
  jarvisStatus: JarvisStatus
  voiceState: VoiceState
  /** 0..1, mic input level. Drives the inner pulse intensity. */
  level: number
  /** True while TTS playback is active. */
  speaking: boolean
  /** When false, hide the Listening/Speaking caption under the orb. */
  showCaption?: boolean
}

/**
 * The HUD centrepiece — a concentric-ring reactor orb in the spirit of
 * Tony Stark's interface.
 *
 * Visual layers (outer → inner):
 *   • 4 segmented arcs that rotate continuously
 *   • A double tick-ring with 12 amber/cyan markers
 *   • A thin cyan ring
 *   • A glowing core that pulses with the current activity
 *
 * State colouring:
 *   - Idle      → calm cyan glow, slow rotation
 *   - Listening → brighter inner pulse driven by the mic level
 *   - Thinking  → faster rotation, deeper saturation
 *   - Speaking  → warm amber-cyan blend
 */
export function ReactorOrb(props: ReactorOrbProps): JSX.Element {
  const { jarvisStatus, voiceState, level, speaking } = props

  const isListening = voiceState === 'listening'
  const isTranscribing = voiceState === 'transcribing'
  const isThinking = jarvisStatus === 'sending' || jarvisStatus === 'streaming'

  // Visual scale of the inner core — slightly larger while listening so the
  // mic level reads at a glance.
  const coreScale = isListening
    ? 0.62 + Math.min(0.32, level * 0.7)
    : speaking
      ? 0.6 + Math.sin(Date.now() / 200) * 0.04
      : 0.55

  const coreColour = speaking
    ? 'rgba(245, 158, 11, 0.95)' // warm amber
    : isThinking
      ? 'rgba(34, 211, 238, 0.95)' // bright cyan
      : 'rgba(56, 189, 248, 0.85)' // calm cyan

  const arcSpeed = isThinking ? '7s' : isListening ? '11s' : speaking ? '14s' : '20s'
  const counterArcSpeed = isThinking ? '5s' : speaking ? '10s' : '14s'
  const innerArcSpeed = isThinking ? '3.5s' : '9s'

  return (
    <div className="relative aspect-square w-[min(46vh,520px)] select-none">
      {/* Outer haze — radial cyan glow fading to transparent. */}
      <div
        className="absolute inset-0 rounded-full"
        style={{
          background:
            'radial-gradient(circle at center, rgba(56,189,248,0.18) 0%, rgba(56,189,248,0.06) 35%, transparent 70%)',
        }}
      />

      <svg
        viewBox="0 0 400 400"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="orb-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="35%" stopColor={coreColour} stopOpacity="0.85" />
            <stop offset="85%" stopColor={coreColour} stopOpacity="0.08" />
            <stop offset="100%" stopColor={coreColour} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="arc-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#7dd3fc" />
          </linearGradient>
        </defs>

        {/* Outer dashed ring */}
        <circle
          cx="200"
          cy="200"
          r="190"
          fill="none"
          stroke="rgba(56,189,248,0.35)"
          strokeWidth="1"
          strokeDasharray="2 6"
        />

        {/* Segmented outer arcs (rotate) */}
        <g
          style={{
            transformOrigin: '200px 200px',
            animation: `orb-spin ${arcSpeed} linear infinite`,
          }}
        >
          {[0, 90, 180, 270].map((deg) => (
            <path
              key={deg}
              d="M 200 30 A 170 170 0 0 1 320 80"
              fill="none"
              stroke="url(#arc-grad)"
              strokeWidth="3"
              strokeLinecap="round"
              transform={`rotate(${deg} 200 200)`}
            />
          ))}
        </g>

        {/* Mid ring */}
        <circle
          cx="200"
          cy="200"
          r="148"
          fill="none"
          stroke="rgba(56,189,248,0.55)"
          strokeWidth="1.5"
        />

        {/* Counter-rotating mid arcs */}
        <g
          style={{
            transformOrigin: '200px 200px',
            animation: `orb-spin-reverse ${counterArcSpeed} linear infinite`,
          }}
        >
          {[15, 165].map((deg) => (
            <path
              key={deg}
              d="M 200 70 A 130 130 0 0 1 280 120"
              fill="none"
              stroke="rgba(252,211,77,0.85)"
              strokeWidth="2"
              strokeLinecap="round"
              transform={`rotate(${deg} 200 200)`}
            />
          ))}
        </g>

        {/* Tick marks every 30° */}
        {Array.from({ length: 12 }, (_, i) => i * 30).map((deg) => (
          <line
            key={deg}
            x1="200"
            y1="56"
            x2="200"
            y2={deg % 90 === 0 ? '68' : '64'}
            stroke="rgba(56,189,248,0.85)"
            strokeWidth="2"
            strokeLinecap="round"
            transform={`rotate(${deg} 200 200)`}
          />
        ))}

        {/* Inner thin ring */}
        <circle
          cx="200"
          cy="200"
          r="110"
          fill="none"
          stroke="rgba(56,189,248,0.4)"
          strokeWidth="1"
        />

        {/* Inner fast arcs (rotate) */}
        <g
          style={{
            transformOrigin: '200px 200px',
            animation: `orb-spin ${innerArcSpeed} linear infinite`,
          }}
        >
          <path
            d="M 200 100 A 100 100 0 0 1 290 170"
            fill="none"
            stroke="rgba(56,189,248,0.85)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M 200 300 A 100 100 0 0 1 110 230"
            fill="none"
            stroke="rgba(56,189,248,0.6)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        {/* Reactor core */}
        <circle
          cx="200"
          cy="200"
          r={80 * coreScale}
          fill="url(#orb-core)"
          style={{ transition: 'r 120ms ease-out' }}
        />
        {/* Bright pinhole highlight */}
        <circle
          cx="200"
          cy="200"
          r={Math.max(4, 10 * coreScale)}
          fill="white"
          opacity="0.95"
        />
      </svg>

      {/* Sub-orb caption — visible only when there's something to say */}
      {props.showCaption === true &&
        (isListening || isTranscribing || speaking || isThinking) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[-28px] text-center">
          <span className="rounded-full border border-jarvis-accent/30 bg-jarvis-bg/70 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.35em] text-jarvis-accent backdrop-blur-sm">
            {isListening
              ? 'Listening'
              : isTranscribing
                ? 'Transcribing'
                : speaking
                  ? 'Speaking'
                  : 'Thinking'}
          </span>
        </div>
      )}
    </div>
  )
}
