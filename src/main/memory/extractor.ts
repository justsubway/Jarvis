import { MissingApiKeyError } from '../ai/openai'
import { getOpenAIApiKey, getOpenAIModel } from '../settings'
import { rememberFact } from './vector'

/**
 * Ask the model to distil 0–3 durable facts about the user from a recent
 * exchange. Facts are stored verbatim as embeddings for retrieval on later
 * turns. The prompt is deliberately conservative: most exchanges produce
 * zero facts, and that's the right behaviour — we want signal, not noise.
 */

const EXTRACTOR_SYSTEM_PROMPT = `You are a memory curator for an AI personal assistant.

Given a single recent exchange between the user and the assistant, decide whether the user revealed any durable facts about themselves that the assistant should remember for future conversations.

Durable facts include: name, preferences, projects they're working on, recurring routines, people in their life, tools or apps they use, locations, professional context, dietary restrictions, time zone — anything stable that helps the assistant respond more naturally next time.

Skip:
- Transient state ("I'm tired today")
- Information about world events
- The assistant's own actions or outputs
- Anything the user explicitly asked the assistant to forget
- Trivial details that don't aid future responses

Output strictly a JSON object with this shape, and nothing else:
{ "facts": ["...", "...", ...] }

Each fact is a single declarative sentence in the third person referring to the user as "the user" or by their name if known. Output an empty array if nothing in the exchange is worth remembering.`.trim()

interface ExtractorResponse {
  facts: string[]
}

/** Run the extractor against one user/assistant exchange and persist any
 *  produced facts. Errors are swallowed — fact extraction is best-effort and
 *  must never fail a chat turn. */
export async function extractAndStoreFacts(
  userText: string,
  assistantText: string,
): Promise<{ added: number; facts: string[] }> {
  try {
    const apiKey = getOpenAIApiKey()
    if (!apiKey) throw new MissingApiKeyError()

    const { default: OpenAI } = await import('openai')
    const client = new OpenAI({ apiKey })
    const model = getOpenAIModel()

    const response = await client.chat.completions.create({
      model,
      // Keep token usage minimal — this is a background side-task.
      max_tokens: 300,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: EXTRACTOR_SYSTEM_PROMPT },
        {
          role: 'user',
          content:
            'User said:\n"""\n' +
            userText.trim() +
            '\n"""\n\nAssistant replied:\n"""\n' +
            assistantText.trim() +
            '\n"""\n\nProduce the JSON now.',
        },
      ],
    })

    const raw = response.choices[0]?.message?.content?.trim() ?? ''
    if (raw.length === 0) return { added: 0, facts: [] }

    let parsed: ExtractorResponse
    try {
      parsed = JSON.parse(raw) as ExtractorResponse
    } catch {
      // Model didn't produce valid JSON despite response_format; treat as
      // empty rather than crash.
      return { added: 0, facts: [] }
    }

    const facts = Array.isArray(parsed.facts)
      ? parsed.facts.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : []

    let added = 0
    for (const fact of facts) {
      const id = await rememberFact(fact, 'extractor')
      if (id !== null) {
        added++
        // eslint-disable-next-line no-console
        console.log(`[jarvis] Remembered: ${fact}`)
      }
    }

    return { added, facts }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Fact extraction skipped: ${err instanceof Error ? err.message : String(err)}`,
    )
    return { added: 0, facts: [] }
  }
}
