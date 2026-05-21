import Store from 'electron-store'

/**
 * Settings schema. Persists user preferences (API keys, model choice, voice
 * configuration, etc.) via electron-store, scoped to the app's userData dir.
 * The Settings UI (step 10) writes here; until then we mostly read from
 * process.env with this store as the durable layer for anything the user
 * configures at runtime.
 */
export interface JarvisSettings {
  openaiApiKey?: string
  openaiModel: string
  elevenLabsApiKey?: string
  elevenLabsVoiceId?: string
  tavilyApiKey?: string
  /** When true, Jarvis won't speak its replies out loud. */
  silentMode: boolean
  /** When true, show listening/speaking labels and live transcript during voice activity. */
  showVoiceStatusText: boolean
  /** Tool names the user has "always allowed" — skip the confirmation modal. */
  confirmedTools: string[]
  /** Preferred TTS provider. 'auto' falls back through edge → system. */
  ttsProvider: 'auto' | 'edge' | 'elevenlabs' | 'system'
  /** Voice short-name for Microsoft Edge Neural TTS. */
  edgeVoice: string
  /** Picovoice access key for the wake-word engine (free, console.picovoice.ai). */
  picovoiceAccessKey?: string
  /** Picovoice keyword to listen for. */
  wakeWordKeyword: string
  /** Master switch for wake-word listening. */
  wakeWordEnabled: boolean
}

const DEFAULT_MODEL = 'gpt-4.1-mini'
const DEFAULT_VOICE_ID = 'pNInz6obpgDQGcFmaJgB' // ElevenLabs "Adam"
const DEFAULT_EDGE_VOICE = 'en-GB-RyanNeural'
const DEFAULT_WAKE_KEYWORD = 'jarvis'

const store = new Store<JarvisSettings>({
  name: 'settings',
  defaults: {
    openaiModel: DEFAULT_MODEL,
    silentMode: false,
    showVoiceStatusText: false,
    confirmedTools: [],
    ttsProvider: 'auto',
    edgeVoice: DEFAULT_EDGE_VOICE,
    wakeWordKeyword: DEFAULT_WAKE_KEYWORD,
    wakeWordEnabled: true,
  },
  // Keep secrets out of the app sandbox' shared backup space when possible.
  // electron-store encrypts at rest only if `encryptionKey` is set; we leave
  // that off for v0.1 and revisit when the Settings panel lands.
  clearInvalidConfig: true,
})

/** Get the OpenAI API key. Env var wins so devs can override without touching
 *  the persisted settings; otherwise fall back to the user-configured value. */
export function getOpenAIApiKey(): string | null {
  const fromEnv = process.env['OPENAI_API_KEY']?.trim()
  if (fromEnv) return fromEnv
  const fromStore = store.get('openaiApiKey')
  return fromStore && fromStore.trim().length > 0 ? fromStore.trim() : null
}

export function setOpenAIApiKey(key: string | null): void {
  if (key && key.trim().length > 0) {
    store.set('openaiApiKey', key.trim())
  } else {
    store.delete('openaiApiKey')
  }
}

export function getOpenAIModel(): string {
  // Env var > stored setting > hard-coded default.
  const fromEnv = process.env['OPENAI_MODEL']?.trim()
  if (fromEnv) return fromEnv
  return store.get('openaiModel') || DEFAULT_MODEL
}

export function setOpenAIModel(model: string): void {
  store.set('openaiModel', model.trim() || DEFAULT_MODEL)
}

export function getElevenLabsApiKey(): string | null {
  const fromEnv = process.env['ELEVENLABS_API_KEY']?.trim()
  if (fromEnv) return fromEnv
  const fromStore = store.get('elevenLabsApiKey')
  return fromStore && fromStore.trim().length > 0 ? fromStore.trim() : null
}

export function getElevenLabsVoiceId(): string {
  return (
    process.env['ELEVENLABS_VOICE_ID']?.trim() ||
    store.get('elevenLabsVoiceId') ||
    DEFAULT_VOICE_ID
  )
}

export function getTavilyApiKey(): string | null {
  const fromEnv = process.env['TAVILY_API_KEY']?.trim()
  if (fromEnv) return fromEnv
  const fromStore = store.get('tavilyApiKey')
  return fromStore && fromStore.trim().length > 0 ? fromStore.trim() : null
}

export function getSilentMode(): boolean {
  return store.get('silentMode') === true
}

export function setSilentMode(value: boolean): void {
  store.set('silentMode', value)
}

export function getShowVoiceStatusText(): boolean {
  return store.get('showVoiceStatusText') === true
}

export function setShowVoiceStatusText(value: boolean): void {
  store.set('showVoiceStatusText', value)
}

// ---------------------------------------------------------------------------
// TTS provider + voice
// ---------------------------------------------------------------------------

export function getTtsProvider(): JarvisSettings['ttsProvider'] {
  const fromEnv = process.env['JARVIS_TTS_PROVIDER']?.trim() as
    | JarvisSettings['ttsProvider']
    | undefined
  if (fromEnv && ['auto', 'edge', 'elevenlabs', 'system'].includes(fromEnv)) return fromEnv
  return store.get('ttsProvider') ?? 'auto'
}

export function setTtsProvider(value: JarvisSettings['ttsProvider']): void {
  store.set('ttsProvider', value)
}

export function getEdgeVoice(): string {
  return (
    process.env['JARVIS_EDGE_VOICE']?.trim() ||
    store.get('edgeVoice') ||
    DEFAULT_EDGE_VOICE
  )
}

export function setEdgeVoice(voice: string): void {
  store.set('edgeVoice', voice.trim() || DEFAULT_EDGE_VOICE)
}

// ---------------------------------------------------------------------------
// Wake-word
// ---------------------------------------------------------------------------

export function getPicovoiceAccessKey(): string | null {
  const fromEnv = process.env['PV_ACCESS_KEY']?.trim() || process.env['PICOVOICE_ACCESS_KEY']?.trim()
  if (fromEnv) return fromEnv
  const fromStore = store.get('picovoiceAccessKey')
  return fromStore && fromStore.trim().length > 0 ? fromStore.trim() : null
}

export function setPicovoiceAccessKey(key: string | null): void {
  if (key && key.trim().length > 0) store.set('picovoiceAccessKey', key.trim())
  else store.delete('picovoiceAccessKey')
}

export function getWakeWordKeyword(): string {
  return (
    process.env['JARVIS_WAKE_KEYWORD']?.trim() ||
    store.get('wakeWordKeyword') ||
    DEFAULT_WAKE_KEYWORD
  )
}

export function getWakeWordEnabled(): boolean {
  return store.get('wakeWordEnabled') !== false
}

export function setWakeWordEnabled(value: boolean): void {
  store.set('wakeWordEnabled', value)
}

// ---------------------------------------------------------------------------
// Confirmation allow-list (step 7)
// ---------------------------------------------------------------------------

export function getConfirmedTools(): string[] {
  const value = store.get('confirmedTools')
  return Array.isArray(value) ? value : []
}

export function rememberConfirmedTool(name: string): void {
  if (!name) return
  const current = getConfirmedTools()
  if (current.includes(name)) return
  store.set('confirmedTools', [...current, name])
}

export function forgetConfirmedTool(name: string): void {
  const current = getConfirmedTools()
  const next = current.filter((n) => n !== name)
  if (next.length !== current.length) store.set('confirmedTools', next)
}

export function clearConfirmedTools(): void {
  store.set('confirmedTools', [])
}

/** Convenience for diagnostics + the future Settings panel. */
export function dumpSettings(): Readonly<JarvisSettings> {
  return store.store as Readonly<JarvisSettings>
}
