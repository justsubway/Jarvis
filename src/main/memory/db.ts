import Database from 'better-sqlite3'
import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Persistent storage layer for Jarvis.
 *
 *   • `messages`  — every user/assistant turn ever spoken, scoped by session.
 *                   Used to rebuild the active context (last N turns of the
 *                   *current* session) and to feed the fact extractor.
 *   • `memories`  — durable, atomic statements about the user, each paired
 *                   with a 384-dim Float32 embedding stored as a BLOB. Used
 *                   for similarity retrieval before each request.
 *
 * The DB lives at `app.getPath('userData')/jarvis.db`. The schema is
 * idempotent — startup runs the `CREATE TABLE IF NOT EXISTS` statements so we
 * never need a separate migration step until we evolve a column.
 */

export interface StoredMessage {
  id: number
  sessionId: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  createdAt: number
}

export interface StoredMemory {
  id: number
  content: string
  /** Float32Array as a Node Buffer (length * 4 bytes). */
  embedding: Buffer
  createdAt: number
  lastUsedAt: number | null
  source: string | null
}

let db: Database.Database | null = null
let dbPath: string | null = null

function resolveDbPath(): string {
  if (dbPath) return dbPath
  // app.getPath('userData') only works after `app.whenReady()` fires, which is
  // when this module is first imported in our lifecycle.
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  dbPath = join(dir, 'jarvis.db')
  return dbPath
}

export function getDb(): Database.Database {
  if (db) return db
  const path = resolveDbPath()
  db = new Database(path)
  db.pragma('journal_mode = WAL')   // concurrent reads while writing
  db.pragma('synchronous = NORMAL') // safe-but-fast: fsync only at checkpoints
  db.pragma('foreign_keys = ON')
  bootstrapSchema(db)
  return db
}

function bootstrapSchema(handle: Database.Database): void {
  handle.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id  TEXT NOT NULL,
      role        TEXT NOT NULL,
      content     TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_session_created
      ON messages(session_id, created_at);

    CREATE TABLE IF NOT EXISTS memories (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      content       TEXT NOT NULL UNIQUE,
      embedding     BLOB NOT NULL,
      created_at    INTEGER NOT NULL,
      last_used_at  INTEGER,
      source        TEXT
    );
  `)
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export interface InsertMessageInput {
  sessionId: string
  role: StoredMessage['role']
  content: string
}

export function insertMessage(input: InsertMessageInput): StoredMessage {
  const stmt = getDb().prepare(
    `INSERT INTO messages (session_id, role, content, created_at)
     VALUES (?, ?, ?, ?)`,
  )
  const createdAt = Date.now()
  const info = stmt.run(input.sessionId, input.role, input.content, createdAt)
  return {
    id: Number(info.lastInsertRowid),
    sessionId: input.sessionId,
    role: input.role,
    content: input.content,
    createdAt,
  }
}

export function getRecentMessages(sessionId: string, limit = 20): StoredMessage[] {
  const rows = getDb()
    .prepare(
      `SELECT id, session_id AS sessionId, role, content, created_at AS createdAt
       FROM messages
       WHERE session_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(sessionId, limit) as StoredMessage[]
  // Return in chronological order so callers can append directly to a model
  // message array.
  return rows.reverse()
}

export function countMessages(sessionId?: string): number {
  const stmt = sessionId
    ? getDb().prepare('SELECT COUNT(*) AS n FROM messages WHERE session_id = ?')
    : getDb().prepare('SELECT COUNT(*) AS n FROM messages')
  const row = (sessionId ? stmt.get(sessionId) : stmt.get()) as { n: number }
  return row.n
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

export interface InsertMemoryInput {
  content: string
  embedding: Float32Array
  source?: string
}

export function insertMemory(input: InsertMemoryInput): StoredMemory | null {
  const buffer = Buffer.from(
    input.embedding.buffer,
    input.embedding.byteOffset,
    input.embedding.byteLength,
  )
  const createdAt = Date.now()
  try {
    const info = getDb()
      .prepare(
        `INSERT INTO memories (content, embedding, created_at, source)
         VALUES (?, ?, ?, ?)`,
      )
      .run(input.content, buffer, createdAt, input.source ?? null)
    return {
      id: Number(info.lastInsertRowid),
      content: input.content,
      embedding: buffer,
      createdAt,
      lastUsedAt: null,
      source: input.source ?? null,
    }
  } catch (err) {
    // UNIQUE constraint on `content` makes duplicate facts a no-op rather
    // than an error — exactly the semantics we want for a deduplicated memory.
    if (err instanceof Error && err.message.includes('UNIQUE')) return null
    throw err
  }
}

export function getAllMemories(): StoredMemory[] {
  return getDb()
    .prepare(
      `SELECT id, content, embedding, created_at AS createdAt,
              last_used_at AS lastUsedAt, source
       FROM memories
       ORDER BY created_at DESC`,
    )
    .all() as StoredMemory[]
}

export function deleteMemory(id: number): void {
  getDb().prepare('DELETE FROM memories WHERE id = ?').run(id)
}

export function clearAllMemories(): { messagesCleared: number; memoriesCleared: number } {
  const handle = getDb()
  const tx = handle.transaction(() => {
    const msgInfo = handle.prepare('DELETE FROM messages').run()
    const memInfo = handle.prepare('DELETE FROM memories').run()
    return { messagesCleared: msgInfo.changes, memoriesCleared: memInfo.changes }
  })
  return tx()
}

export function touchMemory(id: number): void {
  getDb()
    .prepare('UPDATE memories SET last_used_at = ? WHERE id = ?')
    .run(Date.now(), id)
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export function closeDb(): void {
  if (db) {
    db.close()
    db = null
  }
}
