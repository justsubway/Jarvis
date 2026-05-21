/**
 * Shared type contracts between the Electron main process and the renderer.
 * Keep this file framework-free (no node, no electron imports) so it can be
 * consumed from both sides via the @shared alias.
 */

export type Role = 'user' | 'assistant' | 'system'

export interface ChatMessage {
  id: string
  role: Role
  content: string
  createdAt: number
  /** True while the assistant is still streaming tokens for this message. */
  streaming?: boolean
  /** Optional label of a tool currently running on the assistant's behalf. */
  toolActivity?: string | null
}

export interface SendMessageRequest {
  text: string
  /** Used by the renderer to correlate the streaming response. */
  clientMessageId: string
}

export interface SendMessageAck {
  /** Server-assigned id for the assistant message that will stream back. */
  assistantMessageId: string
}

export type TokenEvent = {
  messageId: string
  delta: string
}

export type ToolActivityEvent = {
  messageId: string
  /** Human-readable label, e.g. "Searching the web…". Null clears the pill. */
  label: string | null
  /** Optional tool name (machine-readable). */
  name?: string
}

export type MessageCompleteEvent = {
  messageId: string
}

export type ErrorEvent = {
  messageId?: string
  message: string
}

export type OverlayVisibilityEvent = {
  visible: boolean
  /** What caused this visibility change. */
  reason: 'hotkey' | 'tray' | 'wake-word' | 'escape' | 'blur' | 'programmatic'
}

export interface TranscribeAudioRequest {
  /** Raw audio bytes (WebM / Opus from MediaRecorder, by default). */
  audio: ArrayBuffer
  /** MIME type of the payload. */
  mimeType: string
  /** Optional language hint for Whisper (ISO-639-1, e.g. "en"). */
  language?: string
}

export interface TranscribeAudioResponse {
  text: string
  /** Duration of the recording in seconds, when known. */
  durationSeconds?: number
}

export type ToggleListeningEvent = {
  /** What requested the toggle. */
  source: 'hotkey' | 'tray' | 'wake-word'
}

export type SpeakingStateEvent = {
  speaking: boolean
  /** Optional message id this playback corresponds to. */
  messageId?: string
  /** Which TTS provider produced the audio. */
  provider?: 'elevenlabs' | 'system' | 'silent'
}

export type SilentModeChangedEvent = {
  silent: boolean
}

/** When false (default), hide listening/speaking labels and live transcript during voice activity. */
export type ShowVoiceStatusTextChangedEvent = {
  show: boolean
}

export interface MemoryRecord {
  id: number
  content: string
  createdAt: number
  lastUsedAt: number | null
  source: string | null
}

export interface ClearMemoryResult {
  messagesCleared: number
  memoriesCleared: number
}

/** Sent main → renderer when a tool call needs the user's permission. */
export interface ConfirmRequestEvent {
  /** Unique id for this confirmation (OpenAI tool_call.id). */
  callId: string
  /** Internal tool name (e.g. `set_clipboard`). */
  toolName: string
  /** Friendly title for the modal header. */
  displayName: string
  /** Single-sentence description of what's about to happen. */
  summary: string
  /** Raw JSON args, in case the user wants to see the full payload. */
  args: Record<string, unknown>
}

export type ConfirmDecision = 'allow' | 'always' | 'deny'

/** Sent renderer → main with the user's decision. */
export interface ConfirmResponsePayload {
  callId: string
  decision: ConfirmDecision
}

/** Main → renderer: an MP3 to play through an <audio> element. */
export interface PlayAudioRequest {
  playbackId: string
  mimeType: 'audio/mpeg' | 'audio/wav' | 'audio/webm'
  /** Raw audio bytes. Sent as Uint8Array over IPC. */
  data: Uint8Array
}

/** Main → renderer: stop the named playback. */
export interface StopAudioRequest {
  playbackId: string
}

/** Renderer → main: audio lifecycle event. */
export interface AudioEventPayload {
  playbackId: string
  event: 'started' | 'ended' | 'error'
  /** Populated when `event === 'error'`. */
  error?: string
}

export type OverlayMode = 'fullscreen' | 'compact'

export interface OverlayModeEvent {
  mode: OverlayMode
}

/**
 * Live system metrics streamed from main to renderer for the HUD side panels.
 * Pushed roughly once per second while the overlay is visible.
 */
export interface SystemStatsEvent {
  /** Aggregate CPU usage, 0–100. */
  cpuPercent: number
  /** Used memory ratio, 0–1. */
  memoryPercent: number
  /** Used / total RAM in bytes. */
  memoryUsedBytes: number
  memoryTotalBytes: number
  /** Active network interface description, e.g. "Wi-Fi" or "Ethernet". */
  networkInterface: string | null
  /** Local IPv4 address, when available. */
  localIp: string | null
  /** Ping in milliseconds against a known endpoint, null if unreachable. */
  pingMs: number | null
  /** Process uptime in seconds. */
  uptimeSeconds: number
  /** Free-form load average (Unix-only; null on Windows). */
  loadAverage1m: number | null
}

/**
 * The API surface exposed on `window.jarvis` by the preload script.
 * The renderer should import this type and cast `window.jarvis` to it.
 */
export interface JarvisRendererApi {
  sendMessage(req: SendMessageRequest): Promise<SendMessageAck>
  onToken(handler: (e: TokenEvent) => void): () => void
  onToolActivity(handler: (e: ToolActivityEvent) => void): () => void
  onMessageComplete(handler: (e: MessageCompleteEvent) => void): () => void
  onError(handler: (e: ErrorEvent) => void): () => void
  onOverlayVisibility(handler: (e: OverlayVisibilityEvent) => void): () => void
  /** Transcribe an audio blob to text using the configured STT backend. */
  transcribeAudio(req: TranscribeAudioRequest): Promise<TranscribeAudioResponse>
  /** Main → renderer: external (hotkey/tray/wake-word) request to start or
   *  stop the microphone. The renderer decides what 'toggle' means in the
   *  current state. */
  onToggleListening(handler: (e: ToggleListeningEvent) => void): () => void
  /** Tell main the overlay released the microphone (resume wake-word). */
  notifyVoiceCaptureEnded(): void
  /** Subscribe to TTS playback state changes. */
  onSpeakingState(handler: (e: SpeakingStateEvent) => void): () => void
  /** Interrupt any in-progress speech (also handled implicitly when the user
   *  sends a new message). */
  stopSpeaking(): void
  /** Flip silent-mode and persist. Returns the new value. */
  toggleSilentMode(): Promise<boolean>
  /** Subscribe to silent-mode changes (initial value + each toggle). */
  onSilentModeChanged(handler: (e: SilentModeChangedEvent) => void): () => void
  /** Read persisted show-voice-status-text (for initial renderer sync). */
  getShowVoiceStatusText(): Promise<boolean>
  /** Flip whether voice/status text is shown during activity. Returns the new value. */
  toggleShowVoiceStatusText(): Promise<boolean>
  /** Subscribe to show-voice-status-text changes. */
  onShowVoiceStatusTextChanged(
    handler: (e: ShowVoiceStatusTextChangedEvent) => void,
  ): () => void
  /** List all stored long-term memories (for the Settings panel viewer). */
  getMemories(): Promise<MemoryRecord[]>
  /** Delete a single memory by id. */
  deleteMemory(id: number): Promise<void>
  /** Wipe all conversation + memory state (irreversible). */
  clearMemory(): Promise<ClearMemoryResult>
  /** Subscribe to "tool wants confirmation" events. */
  onConfirmRequest(handler: (e: ConfirmRequestEvent) => void): () => void
  /** Send the user's decision back to the main process. */
  respondToConfirmation(payload: ConfirmResponsePayload): void
  /** Subscribe to "play this audio buffer" requests from the main process. */
  onPlayAudio(handler: (req: PlayAudioRequest) => void): () => void
  /** Subscribe to "stop playback" requests from the main process. */
  onStopAudio(handler: (req: StopAudioRequest) => void): () => void
  /** Report a playback lifecycle event back to the main process. */
  sendAudioEvent(payload: AudioEventPayload): void
  /** Subscribe to overlay-mode changes (fullscreen / compact). */
  onOverlayMode(handler: (e: OverlayModeEvent) => void): () => void
  /** Toggle overlay mode (fullscreen ↔ compact). Returns the new mode. */
  toggleOverlayMode(): Promise<OverlayMode>
  /** Subscribe to live system stats (CPU, memory, network, etc.). */
  onSystemStats(handler: (e: SystemStatsEvent) => void): () => void
  /** Tell the main process the renderer wants to dismiss the overlay (e.g. Escape). */
  requestHide(): void
}

declare global {
  interface Window {
    jarvis: JarvisRendererApi
  }
}
