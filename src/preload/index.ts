import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannel } from '@shared/channels'
import type {
  AudioEventPayload,
  ClearMemoryResult,
  ConfirmRequestEvent,
  ConfirmResponsePayload,
  ErrorEvent,
  JarvisRendererApi,
  MemoryRecord,
  MessageCompleteEvent,
  OverlayMode,
  OverlayModeEvent,
  OverlayVisibilityEvent,
  PlayAudioRequest,
  SendMessageAck,
  SendMessageRequest,
  ShowVoiceStatusTextChangedEvent,
  SilentModeChangedEvent,
  SpeakingStateEvent,
  StopAudioRequest,
  SystemStatsEvent,
  TokenEvent,
  ToggleListeningEvent,
  ToolActivityEvent,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '@shared/types'

function subscribe<T>(channel: string, handler: (e: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => handler(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: JarvisRendererApi = {
  sendMessage: (req: SendMessageRequest): Promise<SendMessageAck> =>
    ipcRenderer.invoke(IpcChannel.SendMessage, req),

  onToken: (handler) => subscribe<TokenEvent>(IpcChannel.Token, handler),

  onToolActivity: (handler) =>
    subscribe<ToolActivityEvent>(IpcChannel.ToolActivity, handler),

  onMessageComplete: (handler) =>
    subscribe<MessageCompleteEvent>(IpcChannel.MessageComplete, handler),

  onError: (handler) => subscribe<ErrorEvent>(IpcChannel.Error, handler),

  onOverlayVisibility: (handler) =>
    subscribe<OverlayVisibilityEvent>(IpcChannel.OverlayVisibility, handler),

  transcribeAudio: (req: TranscribeAudioRequest): Promise<TranscribeAudioResponse> =>
    ipcRenderer.invoke(IpcChannel.TranscribeAudio, req),

  onToggleListening: (handler) =>
    subscribe<ToggleListeningEvent>(IpcChannel.ToggleListening, handler),

  notifyVoiceCaptureEnded: (): void => {
    ipcRenderer.send(IpcChannel.VoiceCaptureEnded)
  },

  onSpeakingState: (handler) =>
    subscribe<SpeakingStateEvent>(IpcChannel.SpeakingState, handler),

  stopSpeaking: (): void => {
    ipcRenderer.send(IpcChannel.StopSpeaking)
  },

  toggleSilentMode: (): Promise<boolean> =>
    ipcRenderer.invoke(IpcChannel.ToggleSilentMode),

  onSilentModeChanged: (handler) =>
    subscribe<SilentModeChangedEvent>(IpcChannel.SilentModeChanged, handler),

  getShowVoiceStatusText: (): Promise<boolean> =>
    ipcRenderer.invoke(IpcChannel.GetShowVoiceStatusText),

  toggleShowVoiceStatusText: (): Promise<boolean> =>
    ipcRenderer.invoke(IpcChannel.ToggleShowVoiceStatusText),

  onShowVoiceStatusTextChanged: (handler) =>
    subscribe<ShowVoiceStatusTextChangedEvent>(IpcChannel.ShowVoiceStatusTextChanged, handler),

  getMemories: (): Promise<MemoryRecord[]> =>
    ipcRenderer.invoke(IpcChannel.GetMemories),

  deleteMemory: (id: number): Promise<void> =>
    ipcRenderer.invoke(IpcChannel.DeleteMemory, id),

  clearMemory: (): Promise<ClearMemoryResult> =>
    ipcRenderer.invoke(IpcChannel.ClearMemory),

  onConfirmRequest: (handler) =>
    subscribe<ConfirmRequestEvent>(IpcChannel.ConfirmRequest, handler),

  respondToConfirmation: (payload: ConfirmResponsePayload): void => {
    ipcRenderer.send(IpcChannel.ConfirmResponse, payload)
  },

  onPlayAudio: (handler) =>
    subscribe<PlayAudioRequest>(IpcChannel.PlayAudio, handler),

  onStopAudio: (handler) =>
    subscribe<StopAudioRequest>(IpcChannel.StopAudio, handler),

  sendAudioEvent: (payload: AudioEventPayload): void => {
    ipcRenderer.send(IpcChannel.AudioEvent, payload)
  },

  onOverlayMode: (handler) =>
    subscribe<OverlayModeEvent>(IpcChannel.OverlayMode, handler),

  toggleOverlayMode: (): Promise<OverlayMode> =>
    ipcRenderer.invoke(IpcChannel.ToggleOverlayMode),

  onSystemStats: (handler) =>
    subscribe<SystemStatsEvent>(IpcChannel.SystemStats, handler),

  requestHide: (): void => {
    ipcRenderer.send(IpcChannel.RequestHide)
  },
}

contextBridge.exposeInMainWorld('jarvis', api)
