import type { SupabaseClient } from '@supabase/supabase-js'

export type ScanStatus = 'queued' | 'retryable' | 'needs_review'
interface Capture {
  student_id: string
  event_id: string
  session_type: string
  scan_time: string
  scanned_by: number
  org_id: number
  auth_user_id: string
}
export interface PendingScan extends Capture {
  id: string
  queued_at: string
  status: ScanStatus
  error_message?: string
  attempts: number
}

const DB_NAME = `digits-offline:${import.meta.env.VITE_SUPABASE_URL}`
const STORE = 'pending_scans'
const manila = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', dateStyle: 'short' })

function owner(user: number | null, org: number | null, uid: string | null) {
  if (!user || !org || !uid || user < 1 || org < 1) throw Error('Sign in with an active officer profile first.')
  return [org, user, uid]
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 4)
    let blocked = false
    req.onblocked = () => {
      blocked = true
      reject(Error('Close other scanner tabs and reload to upgrade offline storage.'))
    }
    req.onupgradeneeded = () => {
      const db = req.result
      const store = db.objectStoreNames.contains(STORE)
        ? req.transaction!.objectStore(STORE) : db.createObjectStore(STORE, { keyPath: 'id' })
      if (store.indexNames.contains('scan_key')) store.deleteIndex('scan_key')
      store.createIndex('scan_key', 'scan_key', { unique: true })
      store.createIndex('owner', ['org_id', 'scanned_by', 'auth_user_id'])
      // Preserve older captures for supervised recovery. Never infer a missing
      // Auth identity from the session that happens to upgrade this database.
      const cursor = store.openCursor()
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) return
            const value = row.value
        if (!value.auth_user_id || !value.scanned_by || !value.org_id) {
          row.update({ ...value, status: 'needs_review', error_message: 'Original ownership unverified' })
        }
        row.continue()
      }
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => db.close()
      if (blocked) db.close()
      else resolve(db)
    }
    req.onerror = () => reject(req.error)
  })
}

// A request can succeed and still be rolled back by the transaction.
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode)
      t.onabort = () => reject(t.error ?? Error('Offline storage transaction aborted'))
      const request = run(t.objectStore(STORE))
      t.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

export async function listPendingScans(user: number | null, org: number | null, uid: string | null): Promise<PendingScan[]> {
  const key = owner(user, org, uid)
  return tx('readonly', s => s.index('owner').getAll(key))
}

export async function enqueueScan(scan: Capture) {
  const key = [...owner(scan.scanned_by, scan.org_id, scan.auth_user_id), scan.student_id,
    scan.event_id, scan.session_type, manila.format(new Date(scan.scan_time))]
  // The lookup and insert share a serialized readwrite transaction across tabs.
  const existing = await tx('readwrite', s => {
    const lookup = s.index('scan_key').getKey(key)
    lookup.onsuccess = () => {
      if (lookup.result === undefined) s.add({ ...scan, id: crypto.randomUUID(), scan_key: key,
        queued_at: new Date().toISOString(), status: 'queued', attempts: 0 })
    }
    return lookup
  })
  return { duplicate: existing !== undefined }
}

async function finish(scan: PendingScan, status?: ScanStatus, message?: string) {
  await tx('readwrite', s => {
    const req = s.get(scan.id)
    req.onsuccess = () => {
      const row = req.result as PendingScan | undefined
      if (!row || row.org_id !== scan.org_id || row.scanned_by !== scan.scanned_by || row.auth_user_id !== scan.auth_user_id) return
      if (!status) s.delete(scan.id)
      else if (row.status !== 'needs_review') s.put({ ...row, status, attempts: row.attempts + 1, error_message: message })
    }
    return req
  })
}

export async function flushPendingScans(client: SupabaseClient, user: number | null, org: number | null, uid: string | null) {
  const scans = await listPendingScans(user, org, uid)
  const result = { synced: 0, duplicate: 0, needs_review: 0, retryable: 0 }
  for (const scan of scans) {
    if (scan.status === 'needs_review') {
      result.needs_review++
      continue
    }
    let reason = 'Missing server confirmation. Retry sync.'
    let outcome: keyof typeof result = 'retryable'
    try {
      const { data: { session } } = await client.auth.getSession()
      if (!session || session.user.id !== uid) throw Error('Sign in as the capturing officer to retry.')
      // Pin this request to the checked session, even if another tab signs in.
      const { data, error } = await client.rpc('record_scan', {
        p_student_id: scan.student_id, p_event_id: scan.event_id,
        p_session_type: scan.session_type, p_scan_time: scan.scan_time,
      }).setHeader('Authorization', `Bearer ${session.access_token}`)
      if (!error && data?.status === 'ok' && data.session_type === scan.session_type) outcome = 'synced'
      else if (error?.code === 'P0001' && error.message === `Already scanned for ${scan.session_type}`) outcome = 'duplicate'
      else if (error?.message === 'Event closed') {
        outcome = 'needs_review'
        reason = 'Event closed. Saved on this device for administrator review; not uploaded.'
      } else if (error) reason = error.message
    } catch (e) {
      reason = String(e)
    }
    if (outcome === 'synced' || outcome === 'duplicate') await finish(scan)
    else await finish(scan, outcome, reason)
    result[outcome]++
  }
  return result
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
