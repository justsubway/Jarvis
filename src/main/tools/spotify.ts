import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import { registerTool, type ToolArgs } from '../ai/tools-schema'

const execAsync = promisify(exec)

/**
 * Spotify control via AppleScript on macOS.
 *
 * Everything here talks to the Spotify desktop app — no Spotify Developer
 * API, no OAuth, no account hooks. Means Spotify must already be running
 * (or able to be launched by AppleScript) for these tools to do anything.
 *
 * Read tools (`current_track`) are non-destructive. Playback-control tools
 * are also flagged non-confirmation: pausing music isn't dangerous, and
 * making Sir confirm "yes please pause" every time would be obnoxious.
 */

async function osa(script: string): Promise<string> {
  const { stdout } = await execAsync(
    `osascript -e ${JSON.stringify(script)}`,
    { maxBuffer: 256 * 1024 },
  )
  return stdout.trim()
}

async function ensureSpotifyOpen(): Promise<void> {
  await osa('tell application "Spotify" to activate')
  // Wait briefly for Spotify to become scriptable. AppleScript will throw
  // if we hit it too quickly after a cold-launch.
  await new Promise((r) => setTimeout(r, 250))
}

function macOnly(): void {
  if (process.platform !== 'darwin') {
    throw new Error('Spotify control is currently only implemented on macOS.')
  }
}

export function registerSpotifyTools(): void {
  registerTool({
    name: 'spotify_play_pause',
    displayName: 'Play / pause Spotify',
    description:
      'Toggle Spotify playback. If music is playing it pauses; if paused ' +
      'it resumes. Use for "pause the music", "resume", "play", etc.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      macOnly()
      await ensureSpotifyOpen()
      await osa('tell application "Spotify" to playpause')
      return { output: 'Toggled Spotify playback.' }
    },
  })

  registerTool({
    name: 'spotify_next_track',
    displayName: 'Skip to next Spotify track',
    description: 'Advance Spotify to the next track in the current queue.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      macOnly()
      await ensureSpotifyOpen()
      await osa('tell application "Spotify" to next track')
      return { output: 'Skipped to the next Spotify track.' }
    },
  })

  registerTool({
    name: 'spotify_previous_track',
    displayName: 'Skip to previous Spotify track',
    description: 'Jump Spotify back to the previous track.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      macOnly()
      await ensureSpotifyOpen()
      // AppleScript's previous track only goes back one *if* current position
      // is past the start; calling it twice rewinds reliably.
      await osa('tell application "Spotify" to previous track')
      return { output: 'Went back to the previous Spotify track.' }
    },
  })

  registerTool({
    name: 'spotify_current_track',
    displayName: 'Spotify now playing',
    description:
      'Return what is currently playing on Spotify — track name, artist, ' +
      'album, and whether Spotify is paused or playing. Read-only.',
    requiresConfirmation: false,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    handler: async () => {
      macOnly()
      // Bail out gracefully if Spotify isn't running — no point activating it
      // just to ask what's playing if nothing is.
      const running = await osa(
        'tell application "System Events" to (name of processes) contains "Spotify"',
      )
      if (running !== 'true') {
        return { output: 'Spotify is not running, so nothing is currently playing.' }
      }
      const script = [
        'tell application "Spotify"',
        '  if player state is stopped then return "STATE:stopped"',
        '  set t to name of current track',
        '  set ar to artist of current track',
        '  set al to album of current track',
        '  set st to player state as text',
        '  return "STATE:" & st & "\nTRACK:" & t & "\nARTIST:" & ar & "\nALBUM:" & al',
        'end tell',
      ].join('\n')
      const raw = await osa(script)
      if (raw.includes('STATE:stopped')) return { output: 'Spotify is stopped.' }
      const fields = Object.fromEntries(
        raw
          .split('\n')
          .map((line) => line.split(':'))
          .filter((parts): parts is [string, string] => parts.length >= 2)
          .map(([k, ...rest]) => [k.toLowerCase(), rest.join(':').trim()]),
      )
      const state = fields.state ?? 'unknown'
      const track = fields.track ?? '(unknown)'
      const artist = fields.artist ?? '(unknown artist)'
      const album = fields.album ?? ''
      const stateText = state === 'playing' ? 'Now playing' : 'Paused on'
      return {
        output: album
          ? `${stateText}: "${track}" by ${artist} (from ${album}).`
          : `${stateText}: "${track}" by ${artist}.`,
        meta: { state, track, artist, album },
      }
    },
  })

  registerTool({
    name: 'spotify_play_uri',
    displayName: 'Play a Spotify URI',
    description:
      "Play a specific Spotify track, album, playlist, or artist by its URI " +
      "(e.g. 'spotify:track:6rqhFgbbKwnb9MLmUQDhG6' or a full open.spotify.com " +
      "URL). Use when the user names a song to play AND has provided the " +
      'link, or after `web_search` returned a Spotify URL.',
    requiresConfirmation: false,
    summarizeCall: (args: ToolArgs) => `Play this on Spotify: ${args.uri}`,
    parameters: {
      type: 'object',
      properties: {
        uri: {
          type: 'string',
          description:
            "A Spotify URI ('spotify:track:...', 'spotify:album:...', etc.) " +
            "or an open.spotify.com web URL.",
        },
      },
      required: ['uri'],
      additionalProperties: false,
    },
    handler: async (args) => {
      macOnly()
      const raw = String(args.uri ?? '').trim()
      if (!raw) throw new Error('A Spotify URI or URL is required.')

      // Accept https://open.spotify.com/track/... and rewrite into a spotify:
      // URI, which AppleScript's `play track` accepts.
      const uri = raw.startsWith('http')
        ? raw
            .replace(/^https?:\/\/open\.spotify\.com\//, 'spotify:')
            .replace(/\?.*$/, '')
            .replace(/\//g, ':')
        : raw

      if (!uri.startsWith('spotify:')) {
        throw new Error(`Invalid Spotify URI: ${raw}`)
      }

      await ensureSpotifyOpen()
      // JSON.stringify gives us a properly quoted/escaped AppleScript string.
      await osa(`tell application "Spotify" to play track ${JSON.stringify(uri)}`)
      return { output: `Playing ${uri} on Spotify.`, meta: { uri } }
    },
  })
}
