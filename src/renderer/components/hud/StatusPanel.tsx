import type { JarvisStatus } from '../../hooks/useJarvis'
import type { VoiceState } from '../../hooks/useVoice'
import { HudPanel } from './HudPanel'

interface StatusPanelProps {
  jarvisStatus: JarvisStatus
  voiceState: VoiceState
  speaking: boolean
  silent: boolean
}

function describe(props: StatusPanelProps): { label: string; tone: string } {
  if (props.voiceState === 'listening') {
    return { label: 'LISTENING', tone: 'text-jarvis-accent animate-pulse-soft' }
  }
  if (props.voiceState === 'transcribing') {
    return { label: 'TRANSCRIBING', tone: 'text-jarvis-accent' }
  }
  if (props.jarvisStatus === 'sending' || props.jarvisStatus === 'streaming') {
    return { label: 'PROCESSING', tone: 'text-jarvis-accent' }
  }
  if (props.speaking) {
    return { label: 'SPEAKING', tone: 'text-jarvis-warning' }
  }
  return { label: 'STANDBY', tone: 'text-jarvis-accent/60' }
}

export function StatusPanel(props: StatusPanelProps): JSX.Element {
  const status = describe(props)
  return (
    <HudPanel label="System Status" align="left">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] uppercase tracking-wider text-jarvis-text/60">
          STATUS
        </span>
        <span className={`font-mono text-[14px] tracking-[0.18em] ${status.tone}`}>
          {status.label}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-3 font-mono text-[9px] uppercase tracking-wider text-jarvis-text/60">
        <span>VOICE</span>
        <span className="text-jarvis-text/85">
          {props.silent ? 'MUTED' : props.speaking ? 'OUT ACTIVE' : 'STANDBY'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 font-mono text-[9px] uppercase tracking-wider text-jarvis-text/60">
        <span>MIC</span>
        <span className="text-jarvis-text/85">
          {props.voiceState === 'listening'
            ? 'CAPTURING'
            : props.voiceState === 'transcribing'
              ? 'PROCESSING'
              : 'IDLE'}
        </span>
      </div>
    </HudPanel>
  )
}
