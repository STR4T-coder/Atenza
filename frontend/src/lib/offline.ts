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

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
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

export async function enqueueScan(scan: Omit<PendingScan, 'id' | 'queued_at'>): Promise<void> {
  const id = crypto.randomUUID()
  await tx('readwrite', (s) =>
    s.add({ ...scan, id, queued_at: new Date().toISOString() })
  )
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