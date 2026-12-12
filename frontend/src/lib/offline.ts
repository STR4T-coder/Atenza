import type { SupabaseClient } from '@supabase/supabase-js'

export type ScanStatus = 'queued' | 'synced' | 'duplicate' | 'retryable' | 'needs_review' | 'failed'

export interface PendingScan {
  id: string                    // client_scan_id / idempotency key
  student_id: string
  event_id: string
  section: string               // student's section (may be '' when unknown at capture)
  session_type: string
  scan_time: string             // original capture wall-clock (ISO)
  queued_at: string             // when the row was durably written to IndexedDB
  scanned_by: number            // capturing officer (users.id)
  scanned_by_name: string
  org_id: number                // tenant org at capture time
  status: ScanStatus            // queued | synced | duplicate | retryable | needs_review | failed
  error_message?: string        // last server error, if any
  attempts: number              // replay attempt count
  outcome_reason?: string       // human-readable reason for needs_review / failed
}

// IDs can repeat in a fresh project. Keep the original database intact for recovery.
const DB_NAME = `digits-offline:${import.meta.env.VITE_SUPABASE_URL}`
const STORE = 'pending_scans'
// DB_VERSION 3: adds scanned_by, org_id, status, error_message, attempts plus
// non-unique indexes on org_id and status so a shared device can filter the
// queue by the signing-in officer's org instead of showing someone else's
// pending scans.
const DB_VERSION = 3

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
      const store = req.transaction!.objectStore(STORE)
      if (!store.indexNames.contains('scan_key')) {
        store.createIndex('scan_key', 'scan_key', { unique: true })
      }
      if (!store.indexNames.contains('org_id')) {
        store.createIndex('org_id', 'org_id', { unique: false })
      }
      if (!store.indexNames.contains('status')) {
        store.createIndex('status', 'status', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/**
 * Run a readwrite transaction that get-modifies a single record durably. The
 * promise resolves only after the put completes, so the write is durable when
 * the caller sees success.
 */
async function modifyScan<T>(
  id: string,
  fn: (existing: PendingScan | undefined) => PendingScan | void
): Promise<T | undefined> {
  const db = await openDb()
  return new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite')
    const store = t.objectStore(STORE)
    const getReq = store.get(id)
    getReq.onsuccess = () => {
      const existing = getReq.result as PendingScan | undefined
      const updated = fn(existing)
      if (!updated) {
        resolve(undefined)
        return
      }
      const putReq = store.put(updated)
      putReq.onsuccess = () => resolve(updated as unknown as T)
      putReq.onerror = () => reject(putReq.error)
    }
    getReq.onerror = () => reject(getReq.error)
    t.oncomplete = () => db.close()
    t.onerror = () => db.close()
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

export async function countPendingScans(orgId?: number | null): Promise<number> {
  try {
    return await tx<number>('readonly', (s) => {
      if (orgId === undefined || orgId === null) return s.count()
      return s.index('org_id').count(IDBKeyRange.only(orgId))
    })
  } catch {
    return 0
  }
}

export async function listPendingScans(orgId?: number | null): Promise<PendingScan[]> {
  try {
    return await tx<PendingScan[]>('readonly', (s) => {
      if (orgId === undefined || orgId === null) return s.getAll()
      return s.index('org_id').getAll(IDBKeyRange.only(orgId))
    })
  } catch {
    return []
  }
}

/**
 * Durably enqueue a scan. "Queued" is reported only after the IndexedDB
 * `add` transaction commits (onsuccess). Returns { duplicate: true } when the
 * same student+event+session+date is already queued.
 */
export async function enqueueScan(
  scan: Omit<PendingScan, 'id' | 'queued_at' | 'status' | 'error_message' | 'attempts' | 'outcome_reason'>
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

  const now = new Date().toISOString()
  const record: PendingScan = {
    ...scan,
    id: crypto.randomUUID(),
    queued_at: now,
    status: 'queued',
    error_message: undefined,
    attempts: 0,
    outcome_reason: undefined,
  }

  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite')
    const req = t.objectStore(STORE).add(record)
    req.onsuccess = () => {
      // Only now is the scan durably queued.
      db.close()
      resolve({ duplicate: false })
    }
    req.onerror = () => {
      db.close()
      if (req.error && req.error.name === 'ConstraintError') resolve({ duplicate: true })
      else reject(req.error)
    }
    t.onerror = () => {
      db.close()
      reject(t.error)
    }
  })
}

/**
 * Update a queued scan's status / error / outcome after a durable server
 * outcome is known. Resolves only after the IndexedDB put commits.
 */
export async function updateScanStatus(
  id: string,
  patch: Partial<Pick<PendingScan, 'status' | 'error_message' | 'attempts' | 'outcome_reason'>>
): Promise<void> {
  await modifyScan(id, (existing) => {
    if (!existing) return undefined
    return { ...existing, ...patch }
  })
}

export async function deleteScan(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id))
}

// Structured replay outcome.
export interface FlushResult {
  synced: number
  duplicate: number
  needs_review: number
  failed: number
  retryable: number
  details: Array<{ id: string; student_id: string; outcome: string; reason?: string }>
}

export async function flushPendingScans(
  supabase: SupabaseClient,
  currentUserId: number | null,
  currentOrgId: number | null,
  onError?: (msg: string) => void
): Promise<FlushResult> {
  const pending = await listPendingScans(currentOrgId === undefined ? undefined : currentOrgId)
  const result: FlushResult = {
    synced: 0, duplicate: 0, needs_review: 0, failed: 0, retryable: 0, details: [],
  }

  for (const scan of pending) {
    // Skip entries that already reached a durable outcome (e.g. replayed in
    // another tab but not yet deleted locally).
    if (scan.status === 'synced' || scan.status === 'duplicate' || scan.status === 'needs_review') {
      continue
    }

    const nextAttempt = scan.attempts + 1

    // Ownership guard: on a shared device, only the capturing officer may
    // replay their own scans. Anything else goes to review instead of being
    // attributed to whoever signs in next.
    if (currentUserId !== null && scan.scanned_by !== currentUserId) {
      await updateScanStatus(scan.id, {
        status: 'needs_review',
        attempts: nextAttempt,
        outcome_reason: 'ownership_unverified',
        error_message: 'Captured by another officer; routed for review.',
      })
      await submitLateScan(supabase, scan, 'ownership_unverified', currentOrgId).catch(() => undefined)
      result.needs_review++
      result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'needs_review', reason: 'ownership_unverified' })
      continue
    }

    // Attempt live replay via record_scan.
    let serverError: string | null = null
    try {
      const { error } = await supabase.rpc('record_scan', {
        p_student_id: scan.student_id,
        p_event_id: scan.event_id,
        p_session_type: scan.session_type,
        p_scan_time: scan.scan_time,
      })

      if (!error) {
        await updateScanStatus(scan.id, { status: 'synced', attempts: nextAttempt })
        await deleteScan(scan.id) // durable server outcome confirmed
        result.synced++
        result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'synced' })
        continue
      }

      serverError = error.message
      const lower = error.message.toLowerCase()

      if (/already scanned|duplicate/i.test(lower)) {
        await updateScanStatus(scan.id, { status: 'duplicate', attempts: nextAttempt })
        await deleteScan(scan.id) // durable: server already has it
        result.duplicate++
        result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'duplicate', reason: error.message })
        continue
      }

      if (/event closed/i.test(lower)) {
        // Event completed after the offline capture. Hand off to the review
        // queue; keep the local entry so the officer sees it needs action.
        await updateScanStatus(scan.id, {
          status: 'needs_review',
          attempts: nextAttempt,
          outcome_reason: 'event_closed',
          error_message: error.message,
        })
        await submitLateScan(supabase, scan, 'event_closed', currentOrgId).catch(() => undefined)
        result.needs_review++
        result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'needs_review', reason: 'event_closed' })
        continue
      }

      // Anything else (network, transient) -> retryable; keep queued.
      await updateScanStatus(scan.id, {
        status: 'retryable',
        attempts: nextAttempt,
        error_message: error.message,
      })
      result.retryable++
      result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'retryable', reason: error.message })
      continue
    } catch (err) {
      // Unexpected transport/IndexedDB failure -> retryable; keep queued.
      const msg = err instanceof Error ? err.message : String(err)
      await updateScanStatus(scan.id, {
        status: 'retryable',
        attempts: nextAttempt,
        error_message: msg,
      })
      result.retryable++
      result.details.push({ id: scan.id, student_id: scan.student_id, outcome: 'retryable', reason: msg })
      continue
    }
  }

  const failed = result.retryable
  if (failed > 0 && onError) {
    onError(`${failed} scan(s) could not be replayed and remain queued.`)
  }
  return result
}

/**
 * Hand a scan off to the late_scan_reviews queue so an authorized reviewer can
 * reconcile it. Idempotent on client_scan_id. The local entry is kept (status
 * already set to needs_review by the caller) so it remains visible.
 */
async function submitLateScan(
  supabase: SupabaseClient,
  scan: PendingScan,
  reason: 'event_closed' | 'ownership_unverified',
  currentOrgId: number | null
): Promise<void> {
  if (currentOrgId === null) return
  const { error } = await supabase.rpc('submit_late_scan_review', {
    p_client_scan_id: scan.id,
    p_student_id: scan.student_id,
    p_student_name: scan.scanned_by_name || scan.student_id,
    p_section: scan.section || '',
    p_event_id: scan.event_id,
    p_event_name: '', // not stored locally at capture time; reviewer sees event_id
    p_session_type: scan.session_type,
    p_scan_time: scan.scan_time,
    p_attendance_date: scan.scan_time.slice(0, 10),
    p_scanned_by: scan.scanned_by,
    p_scanned_by_name: scan.scanned_by_name || String(scan.scanned_by),
    p_org_id: currentOrgId,
    p_reason: reason,
  })
  if (error) throw error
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
