import OpenAI from 'openai'
import type { ConfirmRequestEvent } from '@shared/types'
import type { ConversationMessage } from './context'
import { waitForDecision } from './confirmations'
import {
  buildOpenAIToolsParam,
  getTool,
  type ToolDefinition,
  type ToolExecutionResult,
} from './tools-schema'
import {
  getConfirmedTools,
  getOpenAIApiKey,
  getOpenAIModel,
  rememberConfirmedTool,
} from '../settings'

export class MissingApiKeyError extends Error {
  constructor() {
    super(
      'OPENAI_API_KEY is not configured. Set it in your environment or via the ' +
        'Settings panel (coming in step 10).',
    )
    this.name = 'MissingApiKeyError'
  }
}

/** Events emitted by the streaming reply iterator. */
export type AssistantEvent =
  | { kind: 'text'; delta: string }
  | { kind: 'tool-start'; name: string; callId: string; args: string }
  | { kind: 'tool-result'; name: string; callId: string; result: ToolExecutionResult }
  | { kind: 'tool-error'; name: string; callId: string; message: string }
  | { kind: 'confirm-request'; event: ConfirmRequestEvent }
  | { kind: 'confirm-decided'; callId: string; decision: 'allow' | 'always' | 'deny' }
  | { kind: 'done' }

/** Internal accumulator for tool-call fragments arriving over the stream. */
interface ToolCallAccumulator {
  id: string
  name: string
  arguments: string
}

/**
 * Lazily-constructed singleton OpenAI client. Recreated when the API key
 * changes (the Settings UI in step 10 will call `resetClient`).
 */
let cachedClient: OpenAI | null = null
let cachedKey: string | null = null

function getClient(): OpenAI {
  const key = getOpenAIApiKey()
  if (!key) throw new MissingApiKeyError()
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new OpenAI({ apiKey: key })
    cachedKey = key
  }
  return cachedClient
}

export function resetClient(): void {
  cachedClient = null
  cachedKey = null
}

/**
 * Stream an assistant reply for the given conversation. Handles the
 * tool-calling loop: if the model emits tool_calls, we execute them and
 * round-trip results back to the model until it produces a final text
 * response (or hits the safety cap).
 *
 * The yielded events are designed to be forwarded over IPC to the renderer
 * without further transformation.
 */
export async function* streamAssistantReply(
  messages: ConversationMessage[],
  options: { signal?: AbortSignal } = {},
): AsyncGenerator<AssistantEvent, void, void> {
  const client = getClient()
  const model = getOpenAIModel()
  const tools = buildOpenAIToolsParam()

  // Safety cap: how many tool-call rounds we'll permit before forcing the
  // model to produce a textual answer. Prevents an accidental infinite loop
  // if a tool always provokes another call.
  const MAX_ROUNDS = 6
  // Working copy of the message array; we append tool results to it across
  // rounds without mutating the caller's array.
  const working: ConversationMessage[] = messages.slice()

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stream = await client.chat.completions.create(
      {
        model,
        messages: working,
        stream: true,
        ...(tools.length > 0
          ? { tools, tool_choice: 'auto' as const }
          : {}),
      },
      { signal: options.signal },
    )

    let accumulatedText = ''
    const toolCallsById = new Map<number, ToolCallAccumulator>()
    let finishReason: string | null = null

    for await (const chunk of stream) {
      const choice = chunk.choices[0]
      if (!choice) continue
      const delta = choice.delta

      if (delta.content) {
        accumulatedText += delta.content
        yield { kind: 'text', delta: delta.content }
      }

      if (delta.tool_calls) {
        for (const tcDelta of delta.tool_calls) {
          const idx = tcDelta.index
          let acc = toolCallsById.get(idx)
          if (!acc) {
            acc = { id: tcDelta.id ?? '', name: '', arguments: '' }
            toolCallsById.set(idx, acc)
          }
          if (tcDelta.id) acc.id = tcDelta.id
          if (tcDelta.function?.name) acc.name += tcDelta.function.name
          if (tcDelta.function?.arguments) acc.arguments += tcDelta.function.arguments
        }
      }

      if (choice.finish_reason) {
        finishReason = choice.finish_reason
      }
    }

    if (finishReason === 'tool_calls' && toolCallsById.size > 0) {
      // Persist the assistant's tool-call message in the working history,
      // then execute each tool and append its result message.
      const toolCalls = Array.from(toolCallsById.values()).filter((t) => t.name)
      working.push({
        role: 'assistant',
        content: accumulatedText || null,
        tool_calls: toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments },
        })),
      })

      for (const call of toolCalls) {
        yield { kind: 'tool-start', name: call.name, callId: call.id, args: call.arguments }
        const tool: ToolDefinition | undefined = getTool(call.name)
        if (!tool) {
          const message = `Tool "${call.name}" is not registered.`
          yield { kind: 'tool-error', name: call.name, callId: call.id, message }
          working.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({ error: message }),
          })
          continue
        }

        let parsedArgs: Record<string, unknown>
        try {
          parsedArgs = call.arguments ? JSON.parse(call.arguments) : {}
        } catch (err) {
          const message = `Model produced invalid JSON args: ${
            err instanceof Error ? err.message : String(err)
          }`
          yield { kind: 'tool-error', name: call.name, callId: call.id, message }
          working.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({ error: message }),
          })
          continue
        }

        // Confirmation gate.
        if (tool.requiresConfirmation && !getConfirmedTools().includes(tool.name)) {
          const confirmEvent: ConfirmRequestEvent = {
            callId: call.id,
            toolName: tool.name,
            displayName: tool.displayName ?? humaniseName(tool.name),
            summary: tool.summarizeCall?.(parsedArgs) ?? `Run ${tool.name} now?`,
            args: parsedArgs,
          }
          yield { kind: 'confirm-request', event: confirmEvent }
          const decision = await waitForDecision(call.id, tool.name)
          yield { kind: 'confirm-decided', callId: call.id, decision }

          if (decision === 'deny') {
            const message = 'Sir declined to run this tool.'
            yield { kind: 'tool-error', name: call.name, callId: call.id, message }
            working.push({
              role: 'tool',
              tool_call_id: call.id,
              content: JSON.stringify({ error: message, cancelled: true }),
            })
            continue
          }
          if (decision === 'always') rememberConfirmedTool(tool.name)
        }

        try {
          const result = await tool.handler(parsedArgs)
          yield { kind: 'tool-result', name: call.name, callId: call.id, result }
          working.push({
            role: 'tool',
            tool_call_id: call.id,
            content: result.output,
          })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          yield { kind: 'tool-error', name: call.name, callId: call.id, message }
          working.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({ error: message }),
          })
        }
      }
      // Loop again — the model now needs to read the tool results.
      continue
    }

    // No tool calls (or unknown finish_reason): we have a final answer.
    yield { kind: 'done' }
    return
  }

  // Safety net: tool loop never converged.
  yield {
    kind: 'text',
    delta:
      '\n\n(I got stuck in a tool-call loop and stopped to avoid spinning forever. Try rephrasing your request.)',
  }
  yield { kind: 'done' }
}

/** Turn `set_clipboard` → "Set Clipboard" for a friendly modal title. */
function humaniseName(toolName: string): string {
  return toolName
    .split(/[_\-]/g)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}
