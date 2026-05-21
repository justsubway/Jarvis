import {
  getAllMemories,
  insertMemory,
  touchMemory,
  type StoredMemory,
} from './db'

/**
 * Local sentence-embedding pipeline + cosine-similarity search.
 *
 * Uses `Xenova/all-MiniLM-L6-v2` (384-dim, ~23 MB) via @huggingface/transformers.
 * The model is downloaded once to `~/.cache/huggingface/` on first use and
 * reused for every subsequent call.
 *
 * For the foreseeable scale (hundreds → low thousands of stored facts), a
 * brute-force JS cosine similarity is fine — 384 floats × 10 000 vectors is
 * about 3.8 M multiply-adds, which is single-digit-millisecond territory on
 * any modern CPU.
 */

/** Output dimension of all-MiniLM-L6-v2. */
const EMBEDDING_DIM = 384

/** How many memories to surface to the model on each request. */
const DEFAULT_TOP_K = 3

/** Minimum cosine similarity for a memory to be considered "relevant" enough
 *  to inject into the system prompt. Below this, we'd be polluting the
 *  context with unrelated facts. */
const SIMILARITY_FLOOR = 0.28

// The embedder pipeline is heavy to initialise (~1–2 s cold start on M-series
// silicon, longer on first model download). We keep a single instance for the
// lifetime of the process, lazily created and shared across callers.
type EmbedderPipeline = (text: string | string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array }>
let embedderPromise: Promise<EmbedderPipeline> | null = null

async function getEmbedder(): Promise<EmbedderPipeline> {
  if (!embedderPromise) {
    embedderPromise = (async (): Promise<EmbedderPipeline> => {
      // Dynamic import keeps the (heavy) transformers package out of the
      // synchronous startup path. The @huggingface/transformers package is
      // ESM-only and works from our ESM main bundle.
      const { pipeline, env } = await import('@huggingface/transformers')
      // Allow the local-onnxruntime backend; disable browser-cache lookups
      // since we're running in Node.
      env.allowLocalModels = true
      env.allowRemoteModels = true
      // eslint-disable-next-line no-console
      console.log('[jarvis] Loading sentence embedder (Xenova/all-MiniLM-L6-v2)…')
      const pipe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        // @huggingface/transformers v4 lets us pin a smaller quantised variant
        // to keep memory footprint down. The default fp32 model is fine on
        // modern hardware.
      })
      // eslint-disable-next-line no-console
      console.log('[jarvis] Sentence embedder ready.')
      return pipe as unknown as EmbedderPipeline
    })()
  }
  return embedderPromise
}

/** Compute a normalised mean-pooled sentence embedding. Returns a 384-dim
 *  Float32Array. */
export async function embed(text: string): Promise<Float32Array> {
  const embedder = await getEmbedder()
  const out = await embedder(text, { pooling: 'mean', normalize: true })
  // The pipeline returns a typed-array view that may share its backing buffer
  // with internal state — copy so subsequent calls don't mutate ours.
  return new Float32Array(out.data)
}

/** Decode a stored BLOB back into a Float32Array. The BLOB is a contiguous
 *  little-endian Float32 buffer, so we can view it directly. */
function blobToVector(buf: Buffer): Float32Array {
  // Buffers from better-sqlite3 share their underlying ArrayBuffer; we copy
  // for safety against later GC of the source slice.
  const view = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
  if (view.length !== EMBEDDING_DIM) {
    throw new Error(
      `Stored embedding has ${view.length} dims, expected ${EMBEDDING_DIM} — ` +
        'likely a corrupt row.',
    )
  }
  return new Float32Array(view)
}

/** Dot product between two equal-length Float32Arrays. We assume both inputs
 *  are unit-normalised, in which case the dot product *is* cosine similarity. */
function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export interface RetrievedMemory {
  id: number
  content: string
  similarity: number
  createdAt: number
}

/**
 * Search persisted memories for the top-`k` items most similar to `text`.
 *
 * Returns at most `k` results, sorted descending by similarity, filtered by
 * `SIMILARITY_FLOOR`. Side effect: bumps `last_used_at` on each returned row.
 */
export async function recallMemories(
  text: string,
  k = DEFAULT_TOP_K,
): Promise<RetrievedMemory[]> {
  const all = getAllMemories()
  if (all.length === 0) return []

  // Small libraries: inject every fact so preferences aren't missed on unrelated queries.
  if (all.length <= 12) {
    for (const mem of all) touchMemory(mem.id)
    return all.map((mem) => ({
      id: mem.id,
      content: mem.content,
      similarity: 1,
      createdAt: mem.createdAt,
    }))
  }

  const query = await embed(text)

  // Score each stored memory.
  const scored: { mem: StoredMemory; score: number }[] = []
  for (const mem of all) {
    let vector: Float32Array
    try {
      vector = blobToVector(mem.embedding)
    } catch {
      continue // skip corrupt rows
    }
    const score = dot(query, vector)
    scored.push({ mem, score })
  }

  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, k).filter((s) => s.score >= SIMILARITY_FLOOR)

  // Track usage so we could surface popular memories or evict cold ones later.
  for (const s of top) touchMemory(s.mem.id)

  return top.map((s) => ({
    id: s.mem.id,
    content: s.mem.content,
    similarity: s.score,
    createdAt: s.mem.createdAt,
  }))
}

/** Embed `text` and persist it as a new memory. Returns the inserted row id,
 *  or `null` if the content was already stored. */
export async function rememberFact(
  content: string,
  source?: string,
): Promise<number | null> {
  const trimmed = content.trim()
  if (trimmed.length === 0) return null
  const vector = await embed(trimmed)
  const inserted = insertMemory({ content: trimmed, embedding: vector, source })
  return inserted?.id ?? null
}

/** Best-effort eager warm-up so the first user message doesn't pay the full
 *  embedder cold-start cost. Safe to call multiple times. */
export function warmUpEmbedder(): void {
  void getEmbedder().catch((err) => {
    // eslint-disable-next-line no-console
    console.warn(
      `[jarvis] Embedder warm-up failed; memory features will be unavailable: ${
        err instanceof Error ? err.message : String(err)
      }`,
    )
  })
}
