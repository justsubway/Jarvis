import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { IpcChannel } from '@shared/channels'
import type {
  ConfirmResponsePayload,
  ErrorEvent,
  MessageCompleteEvent,
  SendMessageAck,
  SendMessageRequest,
  TokenEvent,
  ToolActivityEvent,
} from '@shared/types'
import { cancelAll, respondToDecision } from '../ai/confirmations'
import { getContext } from '../ai/context'
import {
  MissingApiKeyError,
  streamAssistantReply,
  type AssistantEvent,
} from '../ai/openai'
import { captureExplicitMemories } from '../memory/explicit'
import { extractAndStoreFacts } from '../memory/extractor'
import { recallMemories } from '../memory/vector'
import { getSilentMode } from '../settings'
import { speak, stopSpeaking } from '../voice/tts'
import { hideOverlay } from '../window'

function emit<T>(window: BrowserWindow | null, channel: string, payload: T): void {
  if (!window || window.isDestroyed()) return
  const wc = window.webContents
  if (!wc || wc.isDestroyed() || wc.isCrashed()) return
  try {
    wc.send(channel, payload)
  } catch {
    // The renderer may have just torn down; treat as a no-op rather than
    // letting the error bubble into uncaughtException.
  }
}

/** Friendly labels for the ToolActivity pill. Falls back to the tool name. */
function activityLabel(toolName: string): string {
  const map: Record<string, string> = {
    web_search: 'Searching the web…',
    fetch_page: 'Reading a webpage…',
    summarise_search: 'Summarising results…',
    open_application: 'Opening application…',
    close_application: 'Closing application…',
    set_volume: 'Adjusting volume…',
    take_screenshot: 'Taking a screenshot…',
    take_screenshot_selection: 'Waiting for selection…',
    take_screenshot_window: 'Waiting for window click…',
    get_clipboard: 'Reading clipboard…',
    set_clipboard: 'Copying to clipboard…',
    get_location: 'Checking your location…',
    spotify_play_pause: 'Toggling Spotify…',
    spotify_next_track: 'Next track…',
    spotify_previous_track: 'Previous track…',
    spotify_current_track: 'Checking Spotify…',
    spotify_play_uri: 'Playing on Spotify…',
    read_file: 'Reading file…',
    write_file: 'Writing file…',
    search_files: 'Searching files…',
    list_directory: 'Listing directory…',
    get_events: 'Checking calendar…',
    create_event: 'Creating event…',
    get_emails: 'Reading inbox…',
    compose_email: 'Composing email…',
    run_code: 'Running code…',
    run_shell_command: 'Running shell command…',
  }
  return map[toolName] ?? `Running ${toolName}…`
}

/** Maximum retries on transient OpenAI failures before giving up. */
const MAX_RETRIES = 1

async function runOneAttempt(
  windowGetter: () => BrowserWindow | null,
  assistantMessageId: string,
  abortSignal: AbortSignal,
  retrievedMemories: { content: string; similarity: number }[],
): Promise<{ assistantText: string }> {
  const ctx = getContext()
  let assistantText = ''

  const iterator = streamAssistantReply(ctx.build(retrievedMemories), { signal: abortSignal })
  for await (const event of iterator as AsyncGenerator<AssistantEvent>) {
    switch (event.kind) {
      case 'text': {
        assistantText += event.delta
        const payload: TokenEvent = {
          messageId: assistantMessageId,
          delta: event.delta,
        }
        emit(windowGetter(), IpcChannel.Token, payload)
        break
      }
      case 'tool-start': {
        const payload: ToolActivityEvent = {
          messageId: assistantMessageId,
          label: activityLabel(event.name),
          name: event.name,
        }
        emit(windowGetter(), IpcChannel.ToolActivity, payload)
        break
      }
      case 'tool-result':
      case 'tool-error': {
        const payload: ToolActivityEvent = {
          messageId: assistantMessageId,
          label: null,
          name: event.name,
        }
        emit(windowGetter(), IpcChannel.ToolActivity, payload)
        break
      }
      case 'confirm-request': {
        // While waiting for the user, hide the tool-activity pill so it
        // doesn't look like the tool is still "running".
        emit(windowGetter(), IpcChannel.ToolActivity, {
          messageId: assistantMessageId,
          label: null,
          name: event.event.toolName,
        } satisfies ToolActivityEvent)
        emit(windowGetter(), IpcChannel.ConfirmRequest, event.event)
        break
      }
      case 'confirm-decided': {
        // Once the user has decided, restore the tool-activity indicator
        // (or leave it cleared on deny — the tool-result/tool-error event
        // that follows will handle that).
        if (event.decision !== 'deny') {
          emit(windowGetter(), IpcChannel.ToolActivity, {
            messageId: assistantMessageId,
            label: 'Working…',
            name: '',
          } satisfies ToolActivityEvent)
        }
        break
      }
      case 'done':
        break
    }
  }

  return { assistantText }
}

/** Heuristic: treat any HTTP 5xx, network, or timeout error as retryable. */
function isRetryable(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  if (err.name === 'AbortError') return false
  if (err.name === 'MissingApiKeyError') return false
  const msg = err.message.toLowerCase()
  return (
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('socket hang up') ||
    msg.includes('fetch failed') ||
    /\b5\d\d\b/.test(msg)
  )
}

function userFacingErrorMessage(err: unknown): string {
  if (err instanceof MissingApiKeyError) return err.message
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'Request cancelled.'
    return `I'm having trouble connecting: ${err.message}`
  }
  return "I'm having trouble connecting."
}

export function registerChatIpc(getOverlayWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    IpcChannel.SendMessage,
    async (_event, req: SendMessageRequest): Promise<SendMessageAck> => {
      // A new user message means any previous TTS is no longer relevant.
      stopSpeaking()

      const assistantMessageId = randomUUID()
      const ctx = getContext()
      ctx.add({ role: 'user', content: req.text })

      // Detach from the IPC reply so the renderer gets its ack immediately
      // and starts rendering the streaming assistant bubble.
      void (async () => {
        const abortController = new AbortController()
        try {
          // Retrieve relevant long-term memories for this message. Best-effort:
          // if the embedder isn't ready or fails, we just send the request
          // without memory injection rather than blocking the user.
          let retrievedMemories: { content: string; similarity: number }[] = []
          try {
            await captureExplicitMemories(req.text)
            retrievedMemories = await recallMemories(req.text)
          } catch (err) {
            // eslint-disable-next-line no-console
            console.warn(
              `[jarvis] Memory recall failed: ${err instanceof Error ? err.message : String(err)}`,
            )
          }

          let attempt = 0
          let result: { assistantText: string } | null = null
          let lastError: unknown = null

          while (attempt <= MAX_RETRIES) {
            try {
              result = await runOneAttempt(
                getOverlayWindow,
                assistantMessageId,
                abortController.signal,
                retrievedMemories,
              )
              break
            } catch (err) {
              lastError = err
              if (attempt < MAX_RETRIES && isRetryable(err)) {
                // Backoff briefly before retrying.
                await new Promise((r) => setTimeout(r, 400))
                attempt++
                continue
              }
              throw err
            }
          }

          if (!result) throw lastError ?? new Error('Unknown error')

          // Persist the assistant's final text in conversation context so the
          // next turn has it. Tool messages are accumulated inside
          // streamAssistantReply but are scoped to that single request — by
          // design we only retain the human-readable result in long context.
          ctx.add({ role: 'assistant', content: result.assistantText })

          const done: MessageCompleteEvent = { messageId: assistantMessageId }
          emit(getOverlayWindow(), IpcChannel.MessageComplete, done)

          // Speak the reply out loud unless the user has silenced Jarvis.
          // We fire-and-forget the handle: the TTS module emits its own
          // speaking-state events, and a new user message will cancel it.
          if (!getSilentMode() && result.assistantText.trim().length > 0) {
            speak(result.assistantText)
          }

          // Background-extract durable facts from this exchange. The extractor
          // swallows its own errors and never throws into our flow.
          if (result.assistantText.trim().length > 0) {
            void extractAndStoreFacts(req.text, result.assistantText)
          }
        } catch (err) {
          const payload: ErrorEvent = {
            messageId: assistantMessageId,
            message: userFacingErrorMessage(err),
          }
          emit(getOverlayWindow(), IpcChannel.Error, payload)
        }
      })()

      return { assistantMessageId }
    },
  )

  ipcMain.on(IpcChannel.RequestHide, () => {
    // Treat dismissal as "deny all pending confirmations" so any awaiting
    // tool loops unwind rather than hang silently.
    cancelAll('deny')
    hideOverlay('escape')
  })

  ipcMain.on(IpcChannel.ConfirmResponse, (_event, payload: ConfirmResponsePayload) => {
    if (!payload || typeof payload.callId !== 'string') return
    const decision = payload.decision
    if (decision !== 'allow' && decision !== 'always' && decision !== 'deny') return
    respondToDecision(payload.callId, decision)
  })
}
