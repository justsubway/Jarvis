import { clipboard } from 'electron'
import { registerTool } from '../ai/tools-schema'

/**
 * Clipboard tools. Both are safe-by-construction (no destructive side effects)
 * so they execute without a confirmation prompt.
 */
export function registerClipboardTools(): void {
  registerTool({
    name: 'get_clipboard',
    description:
      "Read the system clipboard's current text contents. Use this when the user " +
      "says things like 'what's in my clipboard', 'summarise the clipboard', or " +
      'wants to refer to text they just copied.',
    requiresConfirmation: false,
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    handler: async () => {
      const text = clipboard.readText() ?? ''
      if (text.length === 0) {
        return { output: '(clipboard is empty)' }
      }
      // Cap to keep tool messages cheap in tokens; the model can ask for more
      // by reading again after the user copies something else.
      const MAX = 8_000
      if (text.length > MAX) {
        return {
          output: `${text.slice(0, MAX)}\n\n…(truncated; clipboard contains ${text.length} characters total)`,
          meta: { truncated: true, originalLength: text.length },
        }
      }
      return { output: text, meta: { length: text.length } }
    },
  })

  registerTool({
    name: 'set_clipboard',
    displayName: 'Copy to clipboard',
    description:
      'Copy text to the system clipboard. Use this when the user asks to copy ' +
      'a snippet, password, command, or summary so they can paste it elsewhere.',
    requiresConfirmation: true,
    summarizeCall: (args) => {
      const text = typeof args.text === 'string' ? args.text : String(args.text ?? '')
      const preview = text.length > 80 ? text.slice(0, 80) + '…' : text
      return `Replace your clipboard with: "${preview}"`
    },
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The text to place on the clipboard.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const text = typeof args.text === 'string' ? args.text : String(args.text ?? '')
      clipboard.writeText(text)
      const len = text.length
      return {
        output: `Copied ${len} character${len === 1 ? '' : 's'} to the clipboard.`,
        meta: { length: len },
      }
    },
  })
}
