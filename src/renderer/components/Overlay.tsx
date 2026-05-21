import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ChatBubble } from './ChatBubble'
import { ConfirmationModal } from './ConfirmationModal'
import { NetworkPanel } from './hud/NetworkPanel'
import { ReactorOrb } from './hud/ReactorOrb'
import { StatusPanel } from './hud/StatusPanel'
import { SystemMetricsPanel } from './hud/SystemMetricsPanel'
import { TimePanel } from './hud/TimePanel'
import { WaveformPanel } from './hud/WaveformPanel'
import { ToolActivity } from './ToolActivity'
import { useAudioPlayback } from '../hooks/useAudioPlayback'
import { useClock } from '../hooks/useClock'
import { useConfirmation } from '../hooks/useConfirmation'
import { useJarvis } from '../hooks/useJarvis'
import { useOverlayMode } from '../hooks/useOverlayMode'
import { useSystemStats } from '../hooks/useSystemStats'
import { useVoice } from '../hooks/useVoice'

/** Number of conversation turns visible at once. The HUD keeps a few more
 *  than the compact card because there's room. */
const VISIBLE_TURNS_HUD = 12
const VISIBLE_TURNS_COMPACT = 8

export function Overlay(): JSX.Element {
  const {
    messages,
    status,
    error: chatError,
    toolActivity,
    speaking,
    silent,
    showVoiceStatusText,
    sendMessage,
    stopSpeaking,
    toggleSilent,
  } = useJarvis()
  const { mode, toggle: toggleMode } = useOverlayMode()
  const stats = useSystemStats()
  const now = useClock()

  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const confirmation = useConfirmation()
  const confirmationRef = useRef(confirmation)
  confirmationRef.current = confirmation

  const onTranscript = useCallback(
    (text: string) => {
      const c = confirmationRef.current
      if (c.pending) {
        const decision = parseConfirmationSpeech(text)
        if (decision) {
          c.decide(decision)
          return
        }
        c.decide('deny')
        return
      }
      void sendMessage(text)
    },
    [sendMessage],
  )
  const voice = useVoice({ onTranscript })
  useAudioPlayback()

  const isHud = mode === 'fullscreen'
  const visibleMessages = useMemo(
    () => messages.slice(-(isHud ? VISIBLE_TURNS_HUD : VISIBLE_TURNS_COMPACT)),
    [messages, isHud],
  )

  // Focus when shown; release the mic when hidden (e.g. main-process Esc shortcut).
  useEffect(() => {
    const off = window.jarvis.onOverlayVisibility(({ visible }) => {
      if (visible) {
        requestAnimationFrame(() => inputRef.current?.focus())
        return
      }
      if (voice.state === 'listening' || voice.state === 'transcribing') {
        void voice.stop()
      }
    })
    return off
  }, [voice])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [visibleMessages])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const isBusy = status === 'sending' || status === 'streaming'
  const isListening = voice.state === 'listening'
  const isTranscribing = voice.state === 'transcribing'
  const combinedError = chatError ?? voice.error
  const inputDisabled = isBusy || isListening || isTranscribing
  const voiceActive = isListening || isTranscribing || speaking || isBusy
  const showStatusChrome = showVoiceStatusText
  const displayMessages = showVoiceStatusText ? visibleMessages : []

  const inputPlaceholder = !showStatusChrome
    ? 'How can I assist, Sir?'
    : isListening
      ? 'Listening… speak now'
      : isTranscribing
        ? 'Transcribing…'
        : isBusy
          ? 'Thinking…'
          : 'How can I assist, Sir?'

  const dismissOverlay = useCallback(() => {
    if (confirmationRef.current.pending) {
      confirmationRef.current.decide('deny')
      return
    }
    if (isListening || isTranscribing) {
      void voice.stop()
      return
    }
    if (speaking) {
      stopSpeaking()
      return
    }
    window.jarvis.requestHide()
  }, [isListening, isTranscribing, speaking, stopSpeaking, voice])

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      dismissOverlay()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [dismissOverlay])

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === 'Escape') {
      e.preventDefault()
      dismissOverlay()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit()
    }
  }

  async function submit(): Promise<void> {
    const text = draft
    if (!text.trim()) return
    setDraft('')
    await sendMessage(text)
  }

  return (
    <div className={isHud ? 'relative h-screen w-screen' : 'relative h-full w-full p-2'}>
      {confirmation.pending && (
        <ConfirmationModal
          request={confirmation.pending}
          onDecide={confirmation.decide}
        />
      )}

      {isHud ? (
        <HudLayout
          stats={stats}
          now={now}
          status={status}
          voiceState={voice.state}
          micLevel={voice.level}
          speaking={speaking}
          silent={silent}
          visibleMessages={displayMessages}
          showStatusChrome={showStatusChrome}
          scrollRef={scrollRef}
          inputRef={inputRef}
          inputPlaceholder={inputPlaceholder}
          inputDisabled={inputDisabled}
          combinedError={combinedError}
          toolActivity={toolActivity}
          isListening={isListening}
          isTranscribing={isTranscribing}
          draft={draft}
          setDraft={setDraft}
          handleKeyDown={handleKeyDown}
          submit={submit}
          voiceToggle={() => void voice.toggle()}
          toggleSilent={() => void toggleSilent()}
          toggleMode={() => void toggleMode()}
        />
      ) : (
        <CompactLayout
          status={status}
          voiceState={voice.state}
          micLevel={voice.level}
          speaking={speaking}
          silent={silent}
          visibleMessages={displayMessages}
          showStatusChrome={showStatusChrome}
          scrollRef={scrollRef}
          inputRef={inputRef}
          inputPlaceholder={inputPlaceholder}
          inputDisabled={inputDisabled}
          combinedError={combinedError}
          toolActivity={toolActivity}
          isListening={isListening}
          isTranscribing={isTranscribing}
          draft={draft}
          setDraft={setDraft}
          handleKeyDown={handleKeyDown}
          submit={submit}
          voiceToggle={() => void voice.toggle()}
          toggleSilent={() => void toggleSilent()}
          toggleMode={() => void toggleMode()}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// HUD (fullscreen) layout
// ---------------------------------------------------------------------------

interface LayoutCommon {
  status: import('../hooks/useJarvis').JarvisStatus
  voiceState: import('../hooks/useVoice').VoiceState
  micLevel: number
  speaking: boolean
  silent: boolean
  showStatusChrome: boolean
  visibleMessages: import('@shared/types').ChatMessage[]
  scrollRef: React.MutableRefObject<HTMLDivElement | null>
  inputRef: React.MutableRefObject<HTMLTextAreaElement | null>
  inputPlaceholder: string
  inputDisabled: boolean
  combinedError: string | null
  toolActivity: string | null
  isListening: boolean
  isTranscribing: boolean
  draft: string
  setDraft: (value: string) => void
  handleKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  submit: () => Promise<void>
  voiceToggle: () => void
  toggleSilent: () => void
  toggleMode: () => void
}

interface HudLayoutProps extends LayoutCommon {
  stats: import('@shared/types').SystemStatsEvent
  now: Date
}

function HudLayout(props: HudLayoutProps): JSX.Element {
  return (
    <div className="hud-backdrop absolute inset-0 flex flex-col">
      {/* Faint grid overlay */}
      <div className="hud-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />

      {/* Corner brackets */}
      <CornerBrackets />

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between px-8 pt-5 pb-2">
        <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.4em] text-jarvis-accent/80">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-jarvis-accent" />
          <span>Jarvis MK I</span>
        </div>
        <div className="flex items-center gap-2">
          <ChromeButton onClick={props.toggleSilent} title={props.silent ? 'Unmute voice' : 'Mute voice'}>
            <SpeakerGlyph muted={props.silent} />
          </ChromeButton>
          <ChromeButton onClick={props.toggleMode} title="Switch to compact mode">
            <CompactGlyph />
          </ChromeButton>
          <ChromeButton onClick={() => window.jarvis.requestHide()} title="Dismiss (Esc)">
            <CloseGlyph />
          </ChromeButton>
        </div>
      </header>

      {/* Body grid: side panels + center reactor */}
      <main className="relative z-10 grid min-h-0 flex-1 grid-cols-[260px_1fr_260px] gap-4 px-8">
        {/* Left column — status panel anchored at the bottom */}
        <div className="flex min-h-0 flex-col gap-4 pb-4 pt-2">
          <WaveformPanel
            level={props.micLevel}
            active={props.isListening}
            showStatusText={props.showStatusChrome}
          />
          <NetworkPanel stats={props.stats} />
          {props.showStatusChrome ? (
            <div className="mt-auto pt-2">
              <StatusPanel
                jarvisStatus={props.status}
                voiceState={props.voiceState}
                speaking={props.speaking}
                silent={props.silent}
              />
            </div>
          ) : null}
        </div>

        {/* Center: reactor + conversation */}
        <div className="relative flex flex-col items-center">
          <div className="flex flex-1 items-center justify-center">
            <ReactorOrb
              jarvisStatus={props.status}
              voiceState={props.voiceState}
              level={props.micLevel}
              speaking={props.speaking}
              showCaption={props.showStatusChrome}
            />
          </div>
          {props.showStatusChrome ? (
            <div
              ref={props.scrollRef}
              className="no-drag mb-2 max-h-[28vh] w-full max-w-2xl overflow-y-auto px-2"
            >
              {props.visibleMessages.length === 0 ? (
                <div className="py-2 text-center font-mono text-[10px] uppercase tracking-[0.35em] text-jarvis-accent/60">
                  Awaiting input, Sir.
                </div>
              ) : (
                <div className="space-y-2">
                  {props.visibleMessages.map((m) => (
                    <ChatBubble key={m.id} message={m} />
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Right column */}
        <div className="flex flex-col gap-4 self-start pt-2">
          <TimePanel now={props.now} />
          <SystemMetricsPanel stats={props.stats} />
          {props.showStatusChrome ? (
            <ToolActivityPanel toolActivity={props.toolActivity} />
          ) : null}
        </div>
      </main>

      {/* Error banner */}
      {props.combinedError && (
        <div className="no-drag relative z-10 mx-8 mb-2 rounded-md border border-jarvis-danger/40 bg-jarvis-danger/10 px-3 py-1.5 text-xs text-jarvis-danger">
          {props.combinedError}
        </div>
      )}

      {/* Bottom input bar */}
      <footer className="relative z-10 px-8 pb-6 pt-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void props.submit()
          }}
          className="mx-auto flex max-w-3xl items-stretch gap-2"
        >
          <button
            type="button"
            onClick={props.voiceToggle}
            title={props.isListening ? 'Stop listening (Esc)' : 'Start dictating (⌘⇧L)'}
            aria-label={props.isListening ? 'Stop listening' : 'Start dictating'}
            className={[
              'flex h-11 w-11 flex-none items-center justify-center rounded-md border transition-colors',
              props.isListening
                ? 'border-jarvis-danger/60 bg-jarvis-danger/20 text-jarvis-danger animate-pulse-soft'
                : props.isTranscribing
                  ? 'border-jarvis-accent/60 bg-jarvis-accent/20 text-jarvis-accent'
                  : 'border-jarvis-accent/40 bg-jarvis-bg/40 text-jarvis-accent hover:border-jarvis-accent/80',
            ].join(' ')}
          >
            <MicGlyph />
          </button>
          <div className="relative flex flex-1 items-center">
            <span className="absolute left-3 font-mono text-[10px] uppercase tracking-[0.35em] text-jarvis-accent/60">
              &gt;
            </span>
            <textarea
              ref={props.inputRef}
              value={props.draft}
              onChange={(e) => props.setDraft(e.target.value)}
              onKeyDown={props.handleKeyDown}
              rows={1}
              placeholder={props.inputPlaceholder}
              disabled={props.inputDisabled}
              className="h-11 w-full resize-none rounded-md border border-jarvis-accent/30 bg-jarvis-bg/40 px-3 py-[10px] pl-7 font-mono text-sm tracking-wide text-jarvis-text placeholder:font-mono placeholder:text-[12px] placeholder:tracking-wide placeholder:text-jarvis-text/40 focus:border-jarvis-accent/80 focus:outline-none focus:ring-1 focus:ring-jarvis-accent/40 disabled:opacity-60"
            />
          </div>
          <button
            type="submit"
            disabled={props.inputDisabled || props.draft.trim().length === 0}
            className="flex h-11 items-center rounded-md border border-jarvis-accent/40 bg-jarvis-accent/20 px-4 font-mono text-[11px] uppercase tracking-[0.3em] text-jarvis-accent transition-colors hover:bg-jarvis-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Send →
          </button>
        </form>
      </footer>
    </div>
  )
}

function ToolActivityPanel(props: { toolActivity: string | null }): JSX.Element {
  return (
    <div
      className="relative rounded-md border border-jarvis-accent/15 bg-jarvis-bg/20 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-jarvis-text/70 backdrop-blur-sm"
      style={{
        clipPath:
          'polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px)',
      }}
    >
      <div className="text-[9px] text-jarvis-accent/70">Active Tool</div>
      <div className="mt-1 min-h-[14px] text-jarvis-text/85">
        {props.toolActivity ?? 'idle'}
      </div>
    </div>
  )
}

function CornerBrackets(): JSX.Element {
  return (
    <>
      <span
        className="hud-corner-bracket left-3 top-3"
        style={{ borderTop: '2px solid', borderLeft: '2px solid' }}
      />
      <span
        className="hud-corner-bracket right-3 top-3"
        style={{ borderTop: '2px solid', borderRight: '2px solid' }}
      />
      <span
        className="hud-corner-bracket bottom-3 left-3"
        style={{ borderBottom: '2px solid', borderLeft: '2px solid' }}
      />
      <span
        className="hud-corner-bracket bottom-3 right-3"
        style={{ borderBottom: '2px solid', borderRight: '2px solid' }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Compact (bottom-right card) layout
// ---------------------------------------------------------------------------

function CompactLayout(props: LayoutCommon): JSX.Element {
  return (
    <div className="overlay-shell flex h-full w-full flex-col">
      <header className="drag-region flex items-center justify-between px-4 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <div className="h-5 w-5 rounded-md bg-jarvis-accent/90 text-center font-mono text-[11px] font-bold leading-5 text-white">
            J
          </div>
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-jarvis-muted">
            Jarvis
          </span>
          {props.speaking && props.showStatusChrome && (
            <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-jarvis-danger/40 bg-jarvis-danger/10 px-2 py-[1px] font-mono text-[9px] uppercase tracking-wider text-jarvis-danger">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-jarvis-danger" />
              speaking
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <ChromeButton onClick={props.toggleSilent} title={props.silent ? 'Unmute' : 'Mute'}>
            <SpeakerGlyph muted={props.silent} />
          </ChromeButton>
          <ChromeButton onClick={props.toggleMode} title="Switch to full HUD">
            <ExpandGlyph />
          </ChromeButton>
          <button
            type="button"
            onClick={() => window.jarvis.requestHide()}
            className="no-drag rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-jarvis-muted transition-colors hover:bg-jarvis-surface hover:text-jarvis-text"
            title="Dismiss (Esc)"
          >
            esc
          </button>
        </div>
      </header>

      <div className="flex flex-col items-center gap-2 px-4 pb-2">
        <div className="-mt-4 h-32 w-32">
          <ReactorOrb
            jarvisStatus={props.status}
            voiceState={props.voiceState}
            level={props.micLevel}
            speaking={props.speaking}
            showCaption={props.showStatusChrome}
          />
        </div>
        {props.showStatusChrome ? (
        <ToolActivity
          label={
              props.isListening
                ? 'Listening…'
                : props.isTranscribing
                  ? 'Transcribing…'
                  : props.speaking
                    ? props.silent
                      ? null
                      : 'Speaking…'
                    : props.toolActivity
          }
        />
        ) : null}
      </div>

      {props.showStatusChrome ? (
        <div
          ref={props.scrollRef}
          className="no-drag flex-1 space-y-2 overflow-y-auto px-4 py-2"
        >
          {props.visibleMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="max-w-[280px] text-sm text-jarvis-muted">
                How can I assist, Sir?
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-jarvis-muted/70">
                ⌘⇧Space toggles · ⌘⇧L dictates
              </p>
            </div>
          ) : (
            props.visibleMessages.map((m) => <ChatBubble key={m.id} message={m} />)
          )}
        </div>
      ) : (
        <div className="flex-1" aria-hidden />
      )}

      {props.combinedError && (
        <div className="no-drag mx-3 mb-2 rounded-md border border-jarvis-danger/40 bg-jarvis-danger/10 px-3 py-1.5 text-xs text-jarvis-danger">
          {props.combinedError}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void props.submit()
        }}
        className="no-drag border-t border-jarvis-border/70 bg-jarvis-surface/40 px-3 py-2"
      >
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={props.voiceToggle}
            title={props.isListening ? 'Stop listening (Esc)' : 'Start dictating (⌘⇧L)'}
            aria-label={props.isListening ? 'Stop listening' : 'Start dictating'}
            className={[
              'flex h-9 w-9 flex-none items-center justify-center rounded-md border transition-colors',
              props.isListening
                ? 'border-jarvis-danger/60 bg-jarvis-danger/20 text-jarvis-danger animate-pulse-soft'
                : props.isTranscribing
                  ? 'border-jarvis-accent/60 bg-jarvis-accent/20 text-jarvis-accent'
                  : 'border-jarvis-border bg-jarvis-bg/60 text-jarvis-muted hover:border-jarvis-accent/60 hover:text-jarvis-accent',
            ].join(' ')}
          >
            <MicGlyph />
          </button>
          <textarea
            ref={props.inputRef}
            value={props.draft}
            onChange={(e) => props.setDraft(e.target.value)}
            onKeyDown={props.handleKeyDown}
            rows={1}
            placeholder={props.inputPlaceholder}
            disabled={props.inputDisabled}
            className="max-h-24 min-h-[36px] w-full resize-none rounded-md border border-jarvis-border bg-jarvis-bg/60 px-3 py-2 text-sm text-jarvis-text placeholder:text-jarvis-muted focus:border-jarvis-accent focus:outline-none focus:ring-1 focus:ring-jarvis-accent/40 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={props.inputDisabled || props.draft.trim().length === 0}
            className="flex h-9 items-center rounded-md border border-jarvis-accent/40 bg-jarvis-accent/20 px-3 font-mono text-[11px] uppercase tracking-wider text-jarvis-accent transition-colors hover:bg-jarvis-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Small bits
// ---------------------------------------------------------------------------

function ChromeButton(
  props: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    children: React.ReactNode
  },
): JSX.Element {
  const { children, className, ...rest } = props
  return (
    <button
      type="button"
      {...rest}
      className={[
        'no-drag flex h-7 w-7 items-center justify-center rounded-md border border-jarvis-accent/15 text-jarvis-accent/70 transition-colors hover:border-jarvis-accent/50 hover:text-jarvis-accent',
        className ?? '',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

function parseConfirmationSpeech(text: string): 'allow' | 'always' | 'deny' | null {
  const t = text
    .toLowerCase()
    .replace(/[.,!?…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return null
  if (/\b(always|every time|each time|from now on|forever|remember this)\b/.test(t)) return 'always'
  if (/\b(yes|yep|yeah|yup|sure|ok|okay|please do|do it|go ahead|proceed|confirm|affirmative|fine|alright|right)\b/.test(t))
    return 'allow'
  if (/\b(no|nope|nah|don'?t|stop|cancel|abort|never|negative|hold on|wait|forget it)\b/.test(t))
    return 'deny'
  return null
}

function MicGlyph(): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="22" />
      <line x1="9" y1="22" x2="15" y2="22" />
    </svg>
  )
}

function SpeakerGlyph({ muted = false }: { muted?: boolean }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="4 9 9 9 13 5 13 19 9 15 4 15" />
      {muted ? (
        <>
          <line x1="17" y1="8" x2="22" y2="13" />
          <line x1="22" y1="8" x2="17" y2="13" />
        </>
      ) : (
        <>
          <path d="M16 8a5 5 0 0 1 0 8" />
          <path d="M19 5a9 9 0 0 1 0 14" />
        </>
      )}
    </svg>
  )
}

function CloseGlyph(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" fill="none">
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </svg>
  )
}

function CompactGlyph(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
      <rect x="13" y="13" width="8" height="8" rx="1" />
      <path d="M3 13v6a2 2 0 0 0 2 2h6" />
    </svg>
  )
}

function ExpandGlyph(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
      <path d="M4 14v6h6" />
      <path d="M20 10V4h-6" />
      <path d="M4 20l7-7" />
      <path d="M20 4l-7 7" />
    </svg>
  )
}
