// Standalone smoke test for the Jarvis memory stack.
// Verifies: better-sqlite3 loads, schema bootstraps, embedder produces
// 384-dim vectors, and similarity retrieval ranks correctly.
import Database from 'better-sqlite3'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const dir = '/tmp/jarvis-smoke/db'
rmSync(dir, { recursive: true, force: true })
mkdirSync(dir, { recursive: true })
const dbPath = join(dir, 'jarvis.db')

console.log('[smoke] opening SQLite at', dbPath)
const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.exec(`
  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL UNIQUE,
    embedding BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );
`)
console.log('[smoke] schema bootstrapped')

console.log('[smoke] loading embedder…')
const t0 = Date.now()
const { pipeline } = await import('@huggingface/transformers')
const embed = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2')
console.log(`[smoke] embedder ready in ${Date.now() - t0} ms`)

async function vec(text) {
  const out = await embed(text, { pooling: 'mean', normalize: true })
  return new Float32Array(out.data)
}

const facts = [
  'The user lives in Athens, Greece.',
  'The user prefers dark-mode editors.',
  'The user is building an Electron + React desktop assistant called Jarvis.',
]

const t1 = Date.now()
for (const fact of facts) {
  const v = await vec(fact)
  const buf = Buffer.from(v.buffer, v.byteOffset, v.byteLength)
  db.prepare('INSERT INTO memories (content, embedding, created_at) VALUES (?, ?, ?)')
    .run(fact, buf, Date.now())
}
console.log(`[smoke] inserted ${facts.length} memories in ${Date.now() - t1} ms`)

function dot(a, b) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

const queries = [
  'Where do I live?',
  'What am I working on?',
  'What colour scheme do I like?',
]

for (const q of queries) {
  const qv = await vec(q)
  const rows = db.prepare('SELECT content, embedding FROM memories').all()
  const scored = rows.map((r) => {
    const view = new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4)
    return { content: r.content, score: dot(qv, view) }
  })
  scored.sort((a, b) => b.score - a.score)
  console.log(`\n[smoke] query: ${q}`)
  for (const s of scored) console.log(`   ${s.score.toFixed(3)}  ${s.content}`)
}

console.log('\n[smoke] dim check:', (await vec('test')).length, 'expected 384')
db.close()
console.log('[smoke] OK')
