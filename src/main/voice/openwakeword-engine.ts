import * as ort from 'onnxruntime-node'
import type { WakeModelPaths } from './wake-models'

/**
 * TypeScript port of openWakeWord's `AudioFeatures` streaming preprocessor +
 * a single-keyword classifier session (hey_jarvis).
 *
 * Reference implementation:
 *   https://github.com/dscripka/openWakeWord/blob/main/openwakeword/utils.py
 */

export const SAMPLE_RATE = 16_000
export const CHUNK_SAMPLES = 1280 // 80 ms @ 16 kHz
const MEL_ROWS = 76
const MEL_COLS = 32
const EMBEDDING_DIM = 96
const FEATURE_FRAMES = 16
const RAW_BUFFER_MAX = SAMPLE_RATE * 10
const MEL_BUFFER_MAX_ROWS = 10 * 97
const FEATURE_BUFFER_MAX_ROWS = 120
const MEL_CONTEXT_SAMPLES = 160 * 3

export interface OpenWakeWordEngineOptions {
  paths: WakeModelPaths
  threshold?: number
  patienceFrames?: number
}

export interface OpenWakeWordSessions {
  mel: ort.InferenceSession
  embedding: ort.InferenceSession
  keyword: ort.InferenceSession
  melInputName: string
  embeddingInputName: string
  keywordInputName: string
  keywordOutputName: string
}

/** Pick the first tensor from an ONNX Runtime run result. */
function firstTensor(
  result: ort.InferenceSession.OnnxValueMapType,
  preferredKey?: string,
): ort.Tensor {
  if (preferredKey && result[preferredKey] instanceof ort.Tensor) {
    return result[preferredKey] as ort.Tensor
  }
  for (const key of Object.keys(result)) {
    if (result[key] instanceof ort.Tensor) return result[key] as ort.Tensor
  }
  throw new Error('ONNX run returned no tensor output')
}

export async function createOpenWakeWordSessions(
  paths: WakeModelPaths,
): Promise<OpenWakeWordSessions> {
  const sessionOptions: ort.SessionOptions = {
    executionProviders: ['cpu'],
    interOpNumThreads: 1,
    intraOpNumThreads: 1,
  }

  const mel = await ort.InferenceSession.create(paths.mel, sessionOptions)
  const embedding = await ort.InferenceSession.create(paths.embedding, sessionOptions)
  const keyword = await ort.InferenceSession.create(paths.keyword, sessionOptions)

  const melInputName = requireInputName(mel, 'mel')
  const embeddingInputName = requireInputName(embedding, 'embedding')
  const keywordInputName = requireInputName(keyword, 'keyword')

  return {
    mel,
    embedding,
    keyword,
    melInputName,
    embeddingInputName,
    keywordInputName,
    keywordOutputName: keyword.outputNames[0] ?? '53',
  }
}

function requireInputName(session: ort.InferenceSession, label: string): string {
  const name = session.inputNames[0]
  if (!name) {
    throw new Error(
      `${label} model has no input names (outputs: ${session.outputNames.join(', ')})`,
    )
  }
  return name
}

export class OpenWakeWordEngine {
  private readonly sessions: OpenWakeWordSessions
  private readonly threshold: number
  private readonly patienceFrames: number

  private rawDataBuffer: number[] = []
  private rawDataRemainder: Int16Array = new Int16Array(0)
  private accumulatedSamples = 0
  private melspectrogramBuffer: Float32Array[] = []
  private featureBuffer: Float32Array[] = []
  private consecutiveHits = 0
  private ready = false

  constructor(sessions: OpenWakeWordSessions, options: OpenWakeWordEngineOptions) {
    this.sessions = sessions
    this.threshold = options.threshold ?? 0.5
    this.patienceFrames = options.patienceFrames ?? 2
    this.melspectrogramBuffer = Array.from({ length: MEL_ROWS }, () =>
      new Float32Array(MEL_COLS).fill(1),
    )
  }

  /** Prime feature buffers (call once before listening). */
  async warmUp(): Promise<void> {
    this.rawDataBuffer = []
    this.rawDataRemainder = new Int16Array(0)
    this.accumulatedSamples = 0
    this.featureBuffer = []
    this.consecutiveHits = 0
    this.melspectrogramBuffer = Array.from({ length: MEL_ROWS }, () =>
      new Float32Array(MEL_COLS).fill(1),
    )
    const warm = new Int16Array(SAMPLE_RATE * 2)
    for (let i = 0; i < warm.length; i++) warm[i] = (Math.random() * 2000 - 1000) | 0
    await this.processAudio(warm)
    this.ready = true
  }

  async processAudio(pcm: Int16Array): Promise<boolean> {
    let work = pcm
    if (this.rawDataRemainder.length > 0) {
      const merged = new Int16Array(this.rawDataRemainder.length + pcm.length)
      merged.set(this.rawDataRemainder)
      merged.set(pcm, this.rawDataRemainder.length)
      work = merged
      this.rawDataRemainder = new Int16Array(0)
    }

    let processedSamples = 0

    if (this.accumulatedSamples + work.length >= CHUNK_SAMPLES) {
      const remainder = (this.accumulatedSamples + work.length) % CHUNK_SAMPLES
      if (remainder !== 0) {
        const evenLen = work.length - remainder
        this.bufferRaw(work.subarray(0, evenLen))
        this.accumulatedSamples += evenLen
        this.rawDataRemainder = work.subarray(evenLen)
      } else {
        this.bufferRaw(work)
        this.accumulatedSamples += work.length
        this.rawDataRemainder = new Int16Array(0)
      }
    } else {
      this.accumulatedSamples += work.length
      this.bufferRaw(work)
    }

    if (this.accumulatedSamples >= CHUNK_SAMPLES && this.accumulatedSamples % CHUNK_SAMPLES === 0) {
      await this.streamingMelspectrogram(this.accumulatedSamples)
      const chunks = this.accumulatedSamples / CHUNK_SAMPLES
      for (let i = chunks - 1; i >= 0; i--) {
        const end =
          i === 0
            ? this.melspectrogramBuffer.length
            : this.melspectrogramBuffer.length + -8 * i
        const start = end - MEL_ROWS
        if (start < 0 || end <= start) continue
        const window = this.melspectrogramBuffer.slice(start, end)
        if (window.length !== MEL_ROWS) continue
        const embedding = await this.runEmbedding(window)
        this.featureBuffer.push(embedding)
      }
      processedSamples = this.accumulatedSamples
      this.accumulatedSamples = 0
    }

    if (this.featureBuffer.length > FEATURE_BUFFER_MAX_ROWS) {
      this.featureBuffer = this.featureBuffer.slice(-FEATURE_BUFFER_MAX_ROWS)
    }

    if (processedSamples === 0 || !this.ready) return false

    const score = await this.scoreKeyword()
    if (score >= this.threshold) {
      this.consecutiveHits++
    } else {
      this.consecutiveHits = 0
    }

    return this.consecutiveHits >= this.patienceFrames
  }

  private bufferRaw(pcm: Int16Array): void {
    for (let i = 0; i < pcm.length; i++) {
      this.rawDataBuffer.push(pcm[i])
      if (this.rawDataBuffer.length > RAW_BUFFER_MAX) {
        this.rawDataBuffer.shift()
      }
    }
  }

  private async streamingMelspectrogram(nSamples: number): Promise<void> {
    const take = Math.min(this.rawDataBuffer.length, nSamples + MEL_CONTEXT_SAMPLES)
    const slice = this.rawDataBuffer.slice(-take)
    const melRows = await this.computeMelRows(slice)
    this.melspectrogramBuffer.push(...melRows)
    if (this.melspectrogramBuffer.length > MEL_BUFFER_MAX_ROWS) {
      this.melspectrogramBuffer = this.melspectrogramBuffer.slice(-MEL_BUFFER_MAX_ROWS)
    }
  }

  private async computeMelRows(samples: number[]): Promise<Float32Array[]> {
    const rows: Float32Array[] = []
    for (let offset = 0; offset + CHUNK_SAMPLES <= samples.length; offset += CHUNK_SAMPLES) {
      const chunk = new Float32Array(CHUNK_SAMPLES)
      for (let i = 0; i < CHUNK_SAMPLES; i++) {
        chunk[i] = samples[offset + i]
      }
      const mel = await this.runMel(chunk)
      rows.push(...mel)
    }
    return rows
  }

  private async runMel(chunk: Float32Array): Promise<Float32Array[]> {
    const inputName = this.sessions.mel.inputNames[0] ?? this.sessions.melInputName
    const input = new ort.Tensor('float32', chunk, [1, CHUNK_SAMPLES])
    const feeds = { [inputName]: input }
    const result = await this.sessions.mel.run(feeds)
    const tensor = firstTensor(result, 'output')
    const data = tensor.data as Float32Array
    const dims = tensor.dims
    const frameCount = dims.length >= 3 ? dims[dims.length - 2] : 1
    const rows: Float32Array[] = []
    for (let f = 0; f < frameCount; f++) {
      const row = new Float32Array(MEL_COLS)
      for (let c = 0; c < MEL_COLS; c++) {
        row[c] = data[f * MEL_COLS + c] / 10 + 2
      }
      rows.push(row)
    }
    return rows
  }

  private async runEmbedding(melWindow: Float32Array[]): Promise<Float32Array> {
    const flat = new Float32Array(MEL_ROWS * MEL_COLS)
    for (let r = 0; r < MEL_ROWS; r++) {
      flat.set(melWindow[r], r * MEL_COLS)
    }
    const input = new ort.Tensor('float32', flat, [1, MEL_ROWS, MEL_COLS, 1])
    const inputName =
      this.sessions.embedding.inputNames[0] ?? this.sessions.embeddingInputName
    const feeds = { [inputName]: input }
    const result = await this.sessions.embedding.run(feeds)
    const tensor = firstTensor(result, 'conv2d_19')
    const data = tensor.data as Float32Array
    const out = new Float32Array(EMBEDDING_DIM)
    const copyLen = Math.min(EMBEDDING_DIM, data.length)
    out.set(data.subarray(0, copyLen))
    return out
  }

  private async scoreKeyword(): Promise<number> {
    if (this.featureBuffer.length < FEATURE_FRAMES) return 0
    const window = this.featureBuffer.slice(-FEATURE_FRAMES)
    const flat = new Float32Array(FEATURE_FRAMES * EMBEDDING_DIM)
    for (let i = 0; i < FEATURE_FRAMES; i++) {
      flat.set(window[i], i * EMBEDDING_DIM)
    }
    const inputName =
      this.sessions.keyword.inputNames[0] ?? this.sessions.keywordInputName
    const feeds: Record<string, ort.Tensor> = {
      [inputName]: new ort.Tensor('float32', flat, [
        1,
        FEATURE_FRAMES,
        EMBEDDING_DIM,
      ]),
    }
    const result = await this.sessions.keyword.run(feeds)
    const tensor = firstTensor(result, this.sessions.keywordOutputName)
    const data = tensor.data as Float32Array
    return data[0] ?? 0
  }
}
