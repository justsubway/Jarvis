import { rememberFact } from './vector'

/**
 * Persist obvious user directives immediately — don't wait for the background
 * LLM extractor (which can miss short "remember …" turns).
 */

function toMemoryFact(clause: string): string {
  let s = clause.trim().replace(/\s*[.!?]+\s*$/u, '')
  if (s.length === 0) return ''

  s = s
    .replace(/^i am\b/i, 'The user is')
    .replace(/^i'm\b/i, "The user is")
    .replace(/^i prefer\b/i, 'The user prefers')
    .replace(/^i want\b/i, 'The user wants')
    .replace(/^i like\b/i, 'The user likes')
    .replace(/^i use\b/i, 'The user uses')
    .replace(/^i always\b/i, 'The user always')
    .replace(/^my\b/i, "The user's")

  if (!/^the user\b/i.test(s)) {
    s = `The user ${s.charAt(0).toLowerCase()}${s.slice(1)}`
  }

  return s.endsWith('.') ? s : `${s}.`
}

function extractRememberClauses(text: string): string[] {
  const clauses: string[] = []
  const patterns = [
    /\bremember\s+(?:that\s+)?(.+?)(?:[.!?]|$)/i,
    /\bdon'?t\s+forget\s+(?:that\s+)?(.+?)(?:[.!?]|$)/i,
    /\bkeep\s+in\s+mind\s+(?:that\s+)?(.+?)(?:[.!?]|$)/i,
    /\bnote\s+(?:that\s+)?(.+?)(?:[.!?]|$)/i,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match?.[1]) clauses.push(match[1])
  }
  return clauses
}

/** Detect standalone preference statements (no "remember" keyword). */
function inferPreferenceFacts(text: string): string[] {
  const facts: string[] = []
  const lower = text.toLowerCase()

  if (
    /\b(celsius|°c|metric)\b/.test(lower) &&
    /\b(prefer|want|use|always|like|degrees? in)\b/.test(lower)
  ) {
    facts.push('The user prefers temperatures in Celsius.')
  }
  if (
    /\b(fahrenheit|°f|imperial)\b/.test(lower) &&
    /\b(prefer|want|use|always|like|degrees? in)\b/.test(lower)
  ) {
    facts.push('The user prefers temperatures in Fahrenheit.')
  }

  return facts
}

/** Store explicit memories from the user's message. Returns count added. */
export async function captureExplicitMemories(userText: string): Promise<number> {
  const text = userText.trim()
  if (text.length === 0) return 0

  const candidates = [
    ...extractRememberClauses(text).map(toMemoryFact),
    ...inferPreferenceFacts(text),
  ].filter((f) => f.length > 0)

  let added = 0
  for (const fact of candidates) {
    const id = await rememberFact(fact, 'explicit')
    if (id !== null) {
      added++
      // eslint-disable-next-line no-console
      console.log(`[jarvis] Remembered: ${fact}`)
    }
  }
  return added
}
