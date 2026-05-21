import type { OpenAI } from 'openai'

/**
 * Single source of truth for the tools we expose to OpenAI. Each entry pairs
 * the JSON schema (sent to the model) with a `handler` that executes the call
 * in the main process. Step 5 will start populating this registry; for now it
 * is intentionally empty so the chat loop can be exercised without tools.
 */

/** Arguments arrive as a JSON object; we keep the type loose at this layer
 *  and let each tool validate its own input. */
export type ToolArgs = Record<string, unknown>

export interface ToolExecutionResult {
  /** Stringified payload that goes back to the model as the tool's response. */
  output: string
  /** Optional structured data (e.g. for renderer-side UI like ToolActivity). */
  meta?: Record<string, unknown>
}

export interface ToolDefinition {
  /** Must match `/^[a-zA-Z0-9_-]{1,64}$/` per OpenAI's spec. */
  name: string
  /** Human-readable description shown to the model. */
  description: string
  /** Whether executing this tool should pause for user confirmation. */
  requiresConfirmation: boolean
  /** Optional title shown in the confirmation modal — defaults to a
   *  prettified version of `name`. */
  displayName?: string
  /** Build the single-sentence prompt the confirmation modal (and voice
   *  callout) shows for a specific invocation. Falls back to a generic
   *  description if omitted. */
  summarizeCall?: (args: ToolArgs) => string
  /** JSON-schema-flavoured parameter spec for the model. */
  parameters: Record<string, unknown>
  /** Implementation executed in the main process. */
  handler: (args: ToolArgs) => Promise<ToolExecutionResult>
}

const registry = new Map<string, ToolDefinition>()

export function registerTool(tool: ToolDefinition): void {
  if (registry.has(tool.name)) {
    throw new Error(`Tool already registered: ${tool.name}`)
  }
  registry.set(tool.name, tool)
}

export function getTool(name: string): ToolDefinition | undefined {
  return registry.get(name)
}

export function listTools(): ToolDefinition[] {
  return Array.from(registry.values())
}

/**
 * Project the registry into the JSON shape OpenAI's chat-completions API
 * expects under `tools: [...]`. Returns an empty array when no tools are
 * registered, which is a valid value (the SDK will simply not advertise
 * tools to the model).
 */
export function buildOpenAIToolsParam(): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return listTools().map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }))
}
