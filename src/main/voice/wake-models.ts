import { app } from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * On-disk cache for the three OpenWakeWord ONNX models that drive the
 * pipeline. Models live in `userData/wake-models/` and are downloaded once
 * on first run; subsequent boots use the cached copies.
 *
 * Sources:
 *   - Mel spectrogram & embedding models are general-purpose; same files
 *     ship with every openwakeword release.
 *   - hey_jarvis is the keyword-specific classifier.
 *
 * Each download is verified by file size as a coarse integrity check (the
 * official upstream files are stable; if a download is interrupted we
 * notice the file is too short and re-fetch).
 */

interface ModelSpec {
  id: 'mel' | 'embedding' | 'jarvis'
  filename: string
  url: string
  /** Minimum acceptable size in bytes. Real sizes are >100KB for each file. */
  minBytes: number
}

const MODELS: ModelSpec[] = [
  {
    id: 'mel',
    filename: 'melspectrogram.onnx',
    url:
      'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/melspectrogram.onnx',
    minBytes: 50_000,
  },
  {
    id: 'embedding',
    filename: 'embedding_model.onnx',
    url:
      'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx',
    minBytes: 300_000,
  },
  {
    id: 'jarvis',
    filename: 'hey_jarvis_v0.1.onnx',
    url:
      'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/hey_jarvis_v0.1.onnx',
    minBytes: 200_000,
  },
]

export interface WakeModelPaths {
  mel: string
  embedding: string
  keyword: string
}

let cachedPaths: WakeModelPaths | null = null

function modelsDir(): string {
  return join(app.getPath('userData'), 'wake-models')
}

async function downloadModel(spec: ModelSpec, dest: string): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(`[jarvis] Downloading ${spec.filename} (${spec.url})…`)
  // GitHub release downloads return a 302; the global fetch follows that
  // automatically. Node 18+ ships fetch as a global.
  const res = await fetch(spec.url, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(
      `Download failed for ${spec.filename}: HTTP ${res.status} ${res.statusText}`,
    )
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.byteLength < spec.minBytes) {
    throw new Error(
      `Downloaded ${spec.filename} is unexpectedly small (${buf.byteLength} bytes). ` +
        'Aborting so we don\'t cache a corrupt file.',
    )
  }
  await writeFile(dest, buf)
  // eslint-disable-next-line no-console
  console.log(
    `[jarvis] Cached ${spec.filename} → ${dest} (${(buf.byteLength / 1024).toFixed(1)} KB).`,
  )
}

/**
 * Ensure all three wake-word models are present on disk. Returns the paths
 * to each. First call may take a few seconds on slow connections; subsequent
 * calls return immediately from the in-memory cache.
 *
 * Throws on any download error so the caller can disable wake-word and log
 * a clear warning instead of running with missing files.
 */
export async function ensureWakeModels(): Promise<WakeModelPaths> {
  if (cachedPaths) return cachedPaths

  const dir = modelsDir()
  await mkdir(dir, { recursive: true })

  for (const spec of MODELS) {
    const dest = join(dir, spec.filename)
    if (!existsSync(dest)) {
      await downloadModel(spec, dest)
    }
  }

  cachedPaths = {
    mel: join(dir, MODELS[0].filename),
    embedding: join(dir, MODELS[1].filename),
    keyword: join(dir, MODELS[2].filename),
  }
  return cachedPaths
}
