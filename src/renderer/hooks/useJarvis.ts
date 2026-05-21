import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '@shared/types'

export type JarvisStatus = 'idle' | 'sending' | 'streaming' | 'error'

interface UseJarvisResult {
  messages: ChatMessage[]
  status: JarvisStatus
  error: string | null
  /** Current tool activity label, e.g. "Searching the web…" or null. */
  toolActivity: string | null
  /** True while a TTS playback is in progress. */
  speaking: boolean
  /** Whether the user has muted voice output. */
  silent: boolean
  /** When true, show listening/speaking labels and live transcript during voice activity. */
  showVoiceStatusText: boolean
  sendMessage: (text: string) => Promise<void>
  stopSpeaking: () => void
  toggleSilent: () => Promise<void>
  toggleShowVoiceStatusText: () => Promise<void>
  clear: () => void
}

function generateClientId(): string {
  // crypto.randomUUID is available in modern Chromium (Electron 33 ships with
  // a recent enough Chromium). Falls back to a timestamp-based id if absent.
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Owns the conversation state for the overlay. Subscribes to streaming token
 * events from the main process and appends deltas to the in-flight assistant
 * message.
 */
export function useJarvis(): UseJarvisResult {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [status, setStatus] = useState<JarvisStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [toolActivity, setToolActivity] = useState<string | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const [silent, setSilent] = useState(false)
  const [showVoiceStatusText, setShowVoiceStatusText] = useState(false)

  // Tracks the currently-streaming assistant message id so token events know
  // which bubble to append to without scanning the array.
  const streamingIdRef = useRef<string | null>(null)

  useEffect(() => {
    void window.jarvis.getShowVoiceStatusText().then(setShowVoiceStatusText)
  }, [])

  useEffect(() => {
    const offToken = window.jarvis.onToken(({ messageId, delta }) => {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === messageId)
        if (idx === -1) return prev
        const next = prev.slice()
        next[idx] = { ...next[idx], content: next[idx].content + delta }
        return next
      })
    })

    const offTool = window.jarvis.onToolActivity(({ messageId, label }) => {
      // Only show activity for the message we're actively rendering.
      if (streamingIdRef.current !== messageId) return
      setToolActivity(label)
    })

    const offComplete = window.jarvis.onMessageComplete(({ messageId }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, streaming: false } : m)),
      )
      if (streamingIdRef.current === messageId) {
        streamingIdRef.current = null
        setStatus('idle')
        setToolActivity(null)
      }
    })

    const offError = window.jarvis.onError(({ messageId, message }) => {
      setError(message)
      setStatus('error')
      setToolActivity(null)
      if (messageId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, streaming: false } : m)),
        )
      }
    })

    const offSpeaking = window.jarvis.onSpeakingState(({ speaking: spk }) => {
      setSpeaking(spk)
    })

    const offSilent = window.jarvis.onSilentModeChanged(({ silent: s }) => {
      setSilent(s)
    })

    const offVoiceText = window.jarvis.onShowVoiceStatusTextChanged(({ show }) => {
      setShowVoiceStatusText(show)
    })

    return () => {
      offToken()
      offTool()
      offComplete()
      offError()
      offSpeaking()
      offSilent()
      offVoiceText()
    }
  }, [])

  const sendMessage = useCallback(async (text: string): Promise<void> => {
    const trimmed = text.trim()
    if (trimmed.length === 0 || status === 'sending' || status === 'streaming') return

    setError(null)
    setStatus('sending')

    const clientMessageId = generateClientId()
    const userMessage: ChatMessage = {
      id: clientMessageId,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    }
    setMessages((prev) => [...prev, userMessage])

    try {
      const { assistantMessageId } = await window.jarvis.sendMessage({
        text: trimmed,
        clientMessageId,
      })

      // Pre-insert an empty assistant bubble that token events will fill in.
      const placeholder: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        streaming: true,
      }
      setMessages((prev) => [...prev, placeholder])
      streamingIdRef.current = assistantMessageId
      setStatus('streaming')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setStatus('error')
    }
  }, [status])

  const clear = useCallback(() => {
    setMessages([])
    setStatus('idle')
    setError(null)
    setToolActivity(null)
    streamingIdRef.current = null
  }, [])

  const stopSpeaking = useCallback(() => {
    window.jarvis.stopSpeaking()
  }, [])

  const toggleSilent = useCallback(async (): Promise<void> => {
    await window.jarvis.toggleSilentMode()
  }, [])

  const toggleShowVoiceStatusText = useCallback(async (): Promise<void> => {
    await window.jarvis.toggleShowVoiceStatusText()
  }, [])

  return {
    messages,
    status,
    error,
    toolActivity,
    speaking,
    silent,
    showVoiceStatusText,
    sendMessage,
    stopSpeaking,
    toggleSilent,
    toggleShowVoiceStatusText,
    clear,
  }
}
