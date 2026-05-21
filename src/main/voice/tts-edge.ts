import { Readable } from 'node:stream'
import type { ProsodyOptions } from 'msedge-tts'

/**
 * Microsoft Edge Read Aloud TTS wrapper.
 *
 * Edge's free, public Read-Aloud endpoint exposes the same neural voices that
 * power Microsoft's Azure Speech Service. No API key. Streams MP3 over a
 * WebSocket. We collect the stream into a single Buffer so the renderer can
 * play it with one HTMLAudioElement source.
 *
 * Recommended voices for a "Jarvis" persona:
 *   - en-GB-RyanNeural    — confident British male (default)
 *   - en-GB-ThomasNeural  — warmer British male
 *   - en-GB-NoahNeural    — younger British male
 *   - en-US-GuyNeural     — American alternative
 */

export interface EdgeSynthesisOptions {
  voice?: string
  /** Speech rate. e.g. '+5%', '-10%'. Default: '+0%'. */
  rate?: string
  /** Pitch shift. e.g. '+2Hz', '-5%'. Default: '+0Hz'. */
  pitch?: string
  /** Volume gain. e.g. '+0%' (default), '-20%'. */
  volume?: string
  /** Aborts an in-flight synthesis. */
  signal?: AbortSignal
}

export const DEFAULT_EDGE_VOICE = 'en-GB-RyanNeural'

/**
 * Synthesise `text` with Edge Neural TTS and return the full MP3 as a Buffer.
 * Throws on any network / synthesis failure so callers can fall back to
 * system TTS.
 */
export async function synthesiseWithEdge(
  text: string,
  options: EdgeSynthesisOptions = {},
): Promise<Buffer> {
  const trimmed = text.trim()
  if (trimmed.length === 0) return Buffer.alloc(0)

  // Lazy-import so the package's WebSocket stack doesn't load until the
  // user actually invokes the Edge path. Keeps startup snappy.
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts')

  const voice = options.voice ?? DEFAULT_EDGE_VOICE
  const tts = new MsEdgeTTS()
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)

  const prosody: ProsodyOptions = {}
  if (options.rate) prosody.rate = options.rate
  if (options.pitch) prosody.pitch = options.pitch
  if (options.volume) prosody.volume = options.volume

  const { audioStream } = tts.toStream(trimmed, prosody)

  try {
    return await collect(audioStream, options.signal)
  } finally {
    // Close the underlying WebSocket — the library reuses it otherwise and
    // we'd leak connections across many calls.
    try {
      tts.close()
    } catch {
      // Already closed / never opened — ignore.
    }
  }
}

function collect(stream: Readable, signal?: AbortSignal): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let aborted = false

    const cleanup = (): void => {
      stream.removeAllListeners('data')
      stream.removeAllListeners('end')
      stream.removeAllListeners('error')
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    const onAbort = (): void => {
      if (aborted) return
      aborted = true
      cleanup()
      try {
        stream.destroy()
      } catch {
        // already destroyed
      }
      reject(new DOMException('Synthesis aborted', 'AbortError'))
    }

    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    stream.on('data', (chunk: Buffer) => chunks.push(chunk))
    stream.on('end', () => {
      if (aborted) return
      cleanup()
      resolve(Buffer.concat(chunks))
    })
    stream.on('error', (err: Error) => {
      if (aborted) return
      cleanup()
      reject(err)
    })
  })
}
