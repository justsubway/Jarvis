import { registerTool } from '../ai/tools-schema'
import { getTavilyApiKey } from '../settings'

interface TavilyResult {
  title: string
  url: string
  content: string
  score?: number
  published_date?: string
}

interface TavilyResponse {
  query: string
  answer?: string
  results: TavilyResult[]
}

const TAVILY_ENDPOINT = 'https://api.tavily.com/search'

/**
 * Tavily-backed web search. Returns a markdown-style summary the model can
 * read and cite. Safe-to-execute: no destructive side effects.
 */
export function registerWebSearchTools(): void {
  registerTool({
    name: 'web_search',
    description:
      'Search the web for up-to-date information. Use this for questions about ' +
      "current events, recent news, today's weather, stock prices, sports scores, " +
      "library/API documentation that may have changed, or anything where your " +
      "training-time knowledge could be stale. Always cite the URL when reporting " +
      "results back to the user.",
    requiresConfirmation: false,
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query, phrased as you would type into Google.',
        },
        max_results: {
          type: 'integer',
          minimum: 1,
          maximum: 10,
          description: 'How many results to return (1–10). Defaults to 5.',
        },
        search_depth: {
          type: 'string',
          enum: ['basic', 'advanced'],
          description:
            "'basic' for cheap, fast answers; 'advanced' for deeper research with " +
            'longer content snippets. Use advanced only when basic is insufficient.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const apiKey = getTavilyApiKey()
      if (!apiKey) {
        throw new Error(
          'TAVILY_API_KEY is not configured. Add it to your .env file or the ' +
            'Settings panel to enable web search.',
        )
      }
      const query = String(args.query ?? '').trim()
      if (!query) throw new Error('A search query is required.')

      const maxResults = Math.max(
        1,
        Math.min(10, Math.round(Number(args.max_results ?? 5))),
      )
      const depth = args.search_depth === 'advanced' ? 'advanced' : 'basic'

      const response = await fetch(TAVILY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          search_depth: depth,
          max_results: maxResults,
          include_answer: true,
          include_raw_content: false,
          include_images: false,
        }),
      })

      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new Error(
          `Tavily search failed (${response.status} ${response.statusText})${body ? `: ${body.slice(0, 200)}` : ''}`,
        )
      }

      const data = (await response.json()) as TavilyResponse

      const lines: string[] = []
      if (data.answer && data.answer.trim().length > 0) {
        lines.push(`Direct answer: ${data.answer.trim()}`)
        lines.push('')
      }
      if (data.results && data.results.length > 0) {
        lines.push(`Top ${data.results.length} results:`)
        for (const [i, r] of data.results.entries()) {
          const snippet = (r.content ?? '').trim().slice(0, 600)
          const date = r.published_date ? ` (${r.published_date})` : ''
          lines.push(`${i + 1}. ${r.title}${date}`)
          lines.push(`   ${r.url}`)
          if (snippet) lines.push(`   ${snippet}`)
        }
      } else {
        lines.push('No results returned.')
      }

      return {
        output: lines.join('\n'),
        meta: {
          query,
          resultCount: data.results?.length ?? 0,
          hasDirectAnswer: !!data.answer,
          depth,
        },
      }
    },
  })
}
