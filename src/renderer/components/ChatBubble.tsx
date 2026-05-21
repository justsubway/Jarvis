import type { ChatMessage } from '@shared/types'

interface ChatBubbleProps {
  message: ChatMessage
}

function formatTimestamp(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function ChatBubble({ message }: ChatBubbleProps): JSX.Element {
  const isUser = message.role === 'user'

  return (
    <div
      className={`group flex w-full animate-fade-in ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      {!isUser && (
        <div
          className="mr-2 mt-1 flex h-6 w-6 flex-none items-center justify-center rounded-md border border-jarvis-border bg-jarvis-surface font-mono text-[11px] font-semibold text-jarvis-accent"
          aria-hidden="true"
        >
          J
        </div>
      )}
      <div className="flex max-w-[78%] flex-col">
        <div
          className={[
            'rounded-2xl px-3 py-2 text-sm leading-snug',
            isUser
              ? 'bg-jarvis-accent text-white rounded-br-sm'
              : 'bg-jarvis-surface text-jarvis-text border border-jarvis-border rounded-bl-sm',
          ].join(' ')}
        >
          {message.content || (message.streaming ? (
            <span className="inline-flex items-center gap-1 text-jarvis-muted">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:120ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current [animation-delay:240ms]" />
            </span>
          ) : null)}
          {message.streaming && message.content.length > 0 && (
            <span className="ml-0.5 inline-block h-3.5 w-1 -translate-y-[1px] animate-pulse bg-current align-middle" />
          )}
        </div>
        <span
          className={[
            'mt-0.5 px-1 text-[10px] text-jarvis-muted opacity-0 transition-opacity group-hover:opacity-100',
            isUser ? 'text-right' : 'text-left',
          ].join(' ')}
        >
          {formatTimestamp(message.createdAt)}
        </span>
      </div>
    </div>
  )
}
