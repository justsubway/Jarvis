import { listTools } from '../ai/tools-schema'
import { getTavilyApiKey } from '../settings'
import { registerClipboardTools } from './clipboard'
import { registerLocationTools } from './location'
import { registerScreenshotTools } from './screenshot'
import { registerSpotifyTools } from './spotify'
import { registerSystemTools } from './system'
import { registerWebSearchTools } from './websearch'

/**
 * Register every available tool with the central registry. Called once on
 * app startup. Order doesn't matter — the registry is a flat map by name.
 *
 * As we add more tools (filesystem, calendar, email, browser, code) they slot
 * in here alongside the existing entries. Confirmation handling is centralised
 * in the chat loop and reads `requiresConfirmation` from each tool definition.
 */
export function registerAllTools(): void {
  registerClipboardTools()
  registerSystemTools()
  registerWebSearchTools()
  registerScreenshotTools()
  registerSpotifyTools()
  registerLocationTools()

  // Friendly startup diagnostic so the user can see which tools are live and
  // notice missing prerequisites (e.g. TAVILY_API_KEY).
  const tools = listTools()
    .map((t) => t.name)
    .sort()
  // eslint-disable-next-line no-console
  console.log(`[jarvis] Registered ${tools.length} tool${tools.length === 1 ? '' : 's'}: ${tools.join(', ')}`)
  if (!getTavilyApiKey()) {
    // eslint-disable-next-line no-console
    console.warn(
      '[jarvis] TAVILY_API_KEY not set — web_search will return an error until configured.',
    )
  }
}
