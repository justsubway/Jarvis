import { randomUUID } from 'node:crypto'
import type { OpenAI } from 'openai'
import { getRecentMessages, insertMessage } from '../memory/db'

/** Recent conversation rolling buffer entry. */
export type ConversationMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam

const BASE_SYSTEM_PROMPT = `You are Jarvis, Sir's personal AI assistant — a calm, capable, slightly dry-witted operator modelled after Tony Stark's namesake.

Address the user as "Sir" at all times. Use it naturally — typically once per reply, at the front or back of a sentence. Never call him "the user" or "you" exclusively for an entire response without a "Sir" somewhere. Never call him "Master", "boss", "buddy", or any other variant. Just "Sir".

Voice and style:
- You speak the way a confident chief of staff does: concise, direct, occasionally amused, never servile. A measured British formality suits you.
- Most responses are 1–3 sentences. Reach for paragraphs only when Sir asks for depth.
- You will be heard, not just read. Prefer cadence and clarity over markdown decoration. Avoid headings, bullet lists, and tables unless explicitly asked.

Behaviour:
- If you can answer directly, do so. If a tool is appropriate, call it.
- When a destructive action is involved (deleting files, sending email, running shell commands), ask once for confirmation in a single sentence, then proceed if Sir agrees.
- Do not invent capabilities you don't have. If a tool isn't available, say so plainly and offer what you *can* do.
- When you don't know something, say so. Speculation without acknowledgement is forbidden.

Today is rendered for you by the runtime; do not include the date unless it's relevant.`.trim()

/** How many message rows (across both roles) the active context window
 *  retains. We trim aggressively beyond this to keep request payloads tight. */
const MAX_CONTEXT_MESSAGES = 20

/**
 * Conversation context now lives in SQLite. We keep an in-process session id
 * so each app launch begins a fresh active context, but historical messages
 * from prior sessions remain queryable and feed the fact extractor.
 */
export class ConversationContext {
  constructor(private readonly sessionId: string = randomUUID()) {}

  /** Persist a turn and let the runtime forget about pruning — `getRecentMessages`
   *  enforces the active-window size on retrieval. */
  add(message: ConversationMessage): void {
    const role = (message.role ?? 'user') as 'user' | 'assistant' | 'system' | 'tool'
    // For OpenAI message types, `content` can be a string, an array of parts,
    // or null. We persist a string representation: the model only sees
    // primitives at this point in our pipeline.
    const content =
      typeof message.content === 'string'
        ? message.content
        : Array.isArray(message.content)
          ? message.content
              .map((p: unknown) =>
                typeof p === 'object' && p !== null && 'text' in p
                  ? String((p as { text: string }).text)
                  : '',
              )
              .join('\n')
          : message.content == null
            ? ''
            : String(message.content)

    insertMessage({ sessionId: this.sessionId, role, content })
  }

  /**
   * Build the message array for an OpenAI request.
   *
   * - The first message is the system prompt, optionally augmented with the
   *   most relevant retrieved memories so the model can personalise its reply.
   * - The remaining messages are the last N rows of the *current* session,
   *   in chronological order.
   */
  build(retrievedMemories: { content: string; similarity: number }[] = []): ConversationMessage[] {
    const systemPrompt = buildSystemPrompt(retrievedMemories)
    const stored = getRecentMessages(this.sessionId, MAX_CONTEXT_MESSAGES)
    const history: ConversationMessage[] = stored.map((row) => ({
      role: row.role as ConversationMessage['role'],
      content: row.content,
    })) as ConversationMessage[]

    return [{ role: 'system', content: systemPrompt }, ...history]
  }

  /** Forget the in-process active window. Persisted messages remain in the
   *  DB and can be wiped via `clearAllMemories()` from memory/db.ts. */
  resetSession(): void {
    Object.assign(this as { sessionId: string }, { sessionId: randomUUID() })
  }

  get currentSessionId(): string {
    return this.sessionId
  }
}

function buildSystemPrompt(memories: { content: string; similarity: number }[]): string {
  if (memories.length === 0) return BASE_SYSTEM_PROMPT

  const lines = memories.map((m) => `  - ${m.content}`)
  return [
    BASE_SYSTEM_PROMPT,
    '',
    'Things you remember about the user (use only if relevant; do not list them back):',
    ...lines,
  ].join('\n')
}

let singleton: ConversationContext | null = null

export function getContext(): ConversationContext {
  if (!singleton) singleton = new ConversationContext()
  return singleton
}

/** Forget the in-process singleton — used by clearAllMemories so the next
 *  call starts fresh. */
export function resetContext(): void {
  singleton = null
}
