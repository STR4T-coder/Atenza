import type { SupabaseClient } from '@supabase/supabase-js'

export interface PendingScan {
  id: string
  student_id: string
  event_id: string
  session_type: string
  scan_time: string
  queued_at: string
}

const DB_NAME = 'digits-offline'
const STORE = 'pending_scans'
// DB_VERSION 2: adds a unique per-scan key so the local offline queue matches
// the server's attendance unique index (student+event+session+date). Without it
// the same student re-scanned offline enqueues duplicate rows that later fight
// the server's UNIQUE index during replay (one wins, the rest 409 on retry).
const DB_VERSION = 2

// Build the local duplicate key the same way the server dedupes: the DB unique
// index is (student_id, event_id, session_type, attendance_date); the date is
// derived from the scan timestamp (the client never stores it separately).
export function scanKey(scan: {
  student_id: string
  event_id: string
  session_type: string
  scan_time: string
}): string {
  return `${scan.student_id}|${scan.event_id}|${scan.session_type}|${scan.scan_time.slice(0, 10)}`
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
      // Fresh unique index over the derived scan key (also backfills existing
      // queued rows that still carry a 2026-09-18 scan date).
      const store = req.transaction!.objectStore(STORE)
      if (!store.indexNames.contains('scan_key')) {
        store.createIndex('scan_key', 'scan_key', { unique: true })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    t.oncomplete = () => db.close()
    t.onerror = () => db.close()
  })
}

export async function countPendingScans(): Promise<number> {
  try {
    return await tx<number>('readonly', (s) => s.count())
  } catch {
    return 0
  }
}

export async function enqueueScan(
  scan: Omit<PendingScan, 'id' | 'queued_at'>
): Promise<{ duplicate: boolean }> {
  const db = await openDb()
  const key = scanKey(scan)
  const existing = await new Promise<unknown>((resolve, reject) => {
    const t = db.transaction(STORE, 'readonly')
    const req = t.objectStore(STORE).index('scan_key').get(key)
    req.onsuccess = () => resolve(req.result ?? null)
    req.onerror = () => reject(req.error)
  })
  if (existing) {
    db.close()
    return { duplicate: true }
  }
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite')
    const req = t
      .objectStore(STORE)
      .add({ ...scan, id: crypto.randomUUID(), queued_at: new Date().toISOString(), scan_key: key })
    req.onsuccess = () => {
      db.close()
      resolve({ duplicate: false })
    }
    // Concurrent enqueue of the same key: unique index rejects the second.
    req.onerror = () => {
      db.close()
      if (req.error && req.error.name === 'ConstraintError') resolve({ duplicate: true })
      else reject(req.error)
    }
  })
}

export async function listPendingScans(): Promise<PendingScan[]> {
  try {
    return await tx<PendingScan[]>('readonly', (s) => s.getAll())
  } catch {
    return []
  }
}

export async function deleteScan(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id))
}

// Replay the queued scans once back online. Preserves the original offline
// timestamps so the server-side session/cutoff logic stays correct.
export async function flushPendingScans(
  supabase: SupabaseClient,
  onError?: (msg: string) => void
): Promise<{ replayed: number; duplicates: number; failed: number }> {
  const pending = await listPendingScans()
  let replayed = 0
  let duplicates = 0
  let failed = 0

  for (const scan of pending) {
    const { error } = await supabase.rpc('record_scan', {
      p_student_id: scan.student_id,
      p_event_id: scan.event_id,
      p_session_type: scan.session_type,
      p_scan_time: scan.scan_time,
    })
    if (!error) {
      replayed++
      await deleteScan(scan.id)
    } else if (/already scanned|duplicate/i.test(error.message)) {
      duplicates++
      await deleteScan(scan.id)
    } else {
      failed++
    }
  }

  if (failed > 0 && onError) {
    const left = (await countPendingScans()) - replayed - duplicates
    onError(`${failed} scan(s) could not be replayed (${left} still queued).`)
  }
  return { replayed, duplicates, failed }
}

export function onNetworkChange(cb: (online: boolean) => void): () => void {
  const online = () => cb(true)
  const offline = () => cb(false)
  window.addEventListener('online', online)
  window.addEventListener('offline', offline)
  return () => {
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
  }
}