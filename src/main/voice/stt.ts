import { toFile } from 'openai'
import { getOpenAIApiKey } from '../settings'
import { MissingApiKeyError } from '../ai/openai'

/**
 * Speech-to-text via OpenAI's `whisper-1` endpoint. We deliberately keep this
 * thin: it accepts a raw byte buffer + mime type from the renderer and returns
 * the transcribed text. Step 9+ can swap in a local Whisper model behind the
 * same interface.
 */

/** Whisper has a hard 25 MB upload cap. Reject early to surface a clean
 *  error rather than letting the request fail mid-upload. */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

/** Pick a sensible filename + extension so OpenAI infers the right format.
 *  Whisper supports webm, mp3, mp4, m4a, wav, mpga, mpeg, oga, ogg, flac. */
function suggestFilename(mimeType: string): string {
  const lower = mimeType.toLowerCase()
  if (lower.includes('webm')) return 'recording.webm'
  if (lower.includes('ogg')) return 'recording.ogg'
  if (lower.includes('mp4') || lower.includes('m4a')) return 'recording.m4a'
  if (lower.includes('wav')) return 'recording.wav'
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'recording.mp3'
  return 'recording.webm'
}

/**
 * Transcribe an in-memory audio buffer using the OpenAI Whisper API.
 *
 * @throws {MissingApiKeyError} when OPENAI_API_KEY is not configured.
 * @throws {Error} for upload/network failures or oversized payloads.
 */
export async function transcribeBuffer(args: {
  buffer: Buffer
  mimeType: string
  language?: string
}): Promise<{ text: string }> {
  if (args.buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error(
      `Recording is ${(args.buffer.length / 1024 / 1024).toFixed(1)} MB — exceeds the 25 MB cap.`,
    )
  }

  // Lazy-import the OpenAI client to avoid coupling to ai/openai.ts's
  // streaming singleton — STT has its own lifecycle.
  const { default: OpenAI } = await import('openai')
  const apiKey = getOpenAIApiKey()
  if (!apiKey) throw new MissingApiKeyError()

  const client = new OpenAI({ apiKey })
  const filename = suggestFilename(args.mimeType)
  const file = await toFile(args.buffer, filename, { type: args.mimeType })

  const response = await client.audio.transcriptions.create({
    file,
    model: 'whisper-1',
    ...(args.language ? { language: args.language } : {}),
  })

  return { text: response.text.trim() }
}
