/**
 * Single source of truth for IPC channel names.
 * Importing from one file keeps main + preload + renderer in sync.
 */
export const IpcChannel = {
  SendMessage: 'jarvis:send-message',
  Token: 'jarvis:token',
  ToolActivity: 'jarvis:tool-activity',
  MessageComplete: 'jarvis:message-complete',
  Error: 'jarvis:error',
  OverlayVisibility: 'jarvis:overlay-visibility',
  RequestHide: 'jarvis:request-hide',
  TranscribeAudio: 'jarvis:transcribe-audio',
  /** Main → renderer: external request to start/stop listening (e.g. PTT hotkey). */
  ToggleListening: 'jarvis:toggle-listening',
  /** Renderer → main: overlay finished using the mic (resume wake-word). */
  VoiceCaptureEnded: 'jarvis:voice-capture-ended',
  /** Main → renderer: TTS playback start / stop. */
  SpeakingState: 'jarvis:speaking-state',
  /** Renderer → main: interrupt current TTS playback. */
  StopSpeaking: 'jarvis:stop-speaking',
  /** Renderer → main: toggle silent mode. */
  ToggleSilentMode: 'jarvis:toggle-silent-mode',
  /** Main → renderer: silent-mode setting changed (initial + on toggle). */
  SilentModeChanged: 'jarvis:silent-mode-changed',
  /** Renderer → main: read whether voice/status labels are enabled. */
  GetShowVoiceStatusText: 'jarvis:get-show-voice-status-text',
  /** Renderer → main: toggle whether voice/status labels show during activity. */
  ToggleShowVoiceStatusText: 'jarvis:toggle-show-voice-status-text',
  /** Main → renderer: show-voice-status-text setting changed. */
  ShowVoiceStatusTextChanged: 'jarvis:show-voice-status-text-changed',
  /** Renderer → main: list all stored long-term memories. */
  GetMemories: 'jarvis:get-memories',
  /** Renderer → main: delete one memory by id. */
  DeleteMemory: 'jarvis:delete-memory',
  /** Renderer → main: wipe all conversation + memory state. */
  ClearMemory: 'jarvis:clear-memory',
  /** Main → renderer: a tool wants to run and needs the user's permission. */
  ConfirmRequest: 'jarvis:confirm-request',
  /** Renderer → main: user's decision on a pending confirmation. */
  ConfirmResponse: 'jarvis:confirm-response',
  /** Main → renderer: play this MP3 buffer through an HTMLAudioElement. */
  PlayAudio: 'jarvis:play-audio',
  /** Main → renderer: stop whatever audio playback is currently running. */
  StopAudio: 'jarvis:stop-audio',
  /** Renderer → main: audio playback lifecycle (started / ended / error). */
  AudioEvent: 'jarvis:audio-event',
  /** Main → renderer: current overlay mode (fullscreen vs compact). */
  OverlayMode: 'jarvis:overlay-mode',
  /** Renderer → main: ask the main process to flip the overlay mode. */
  ToggleOverlayMode: 'jarvis:toggle-overlay-mode',
  /** Main → renderer: system-stats heartbeat (CPU, memory, network). */
  SystemStats: 'jarvis:system-stats',
} as const

export type IpcChannelName = (typeof IpcChannel)[keyof typeof IpcChannel]
