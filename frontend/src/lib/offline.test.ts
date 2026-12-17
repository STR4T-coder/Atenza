import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import type { SupabaseClient } from '@supabase/supabase-js'
import { attendanceQueue } from '../features/attendance/delivery'
import { enqueueScan, listPendingScans, flushPendingScans, uploadScan, readLegacyScans, recoverLegacyScan } from './offline'

const scan = { org_id: 1, scanned_by: 2, auth_user_id: 'officer', student_id: '1234567',
  event_id: 'demo', session_type: 'am_in', scan_time: '2026-12-11T23:59:00Z' }
const list = () => listPendingScans(2, 1, 'officer')
const response = vi.fn()
const rpc = vi.fn(() => ({ setHeader: response }))
const client = { rpc, auth: { getSession: async () => ({ data: { session: { user: { id: 'officer' } } } }) } } as unknown as SupabaseClient
const replay = () => flushPendingScans(client, 2, 1, 'officer')

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals() })

it('keeps captures local while paused, permits manual replay and rejects another officer’s retry', async () => {
  const result = vi.fn()
  const saved = vi.fn()
  const queue = attendanceQueue(client, { id: 2, org_id: 1, auth_user_id: 'officer' }, {
    blocked: () => false, paused: () => true, changed: vi.fn(), result,
  })
  await queue.capture(scan, saved)
  const [row] = await list()
  expect(saved).toHaveBeenCalledWith(row.id, 'queued')
  await queue.replay(false, vi.fn())
  await expect(queue.retry({ ...row, scanned_by: 3, status: 'rejected' })).rejects.toThrow()
  expect(rpc).not.toHaveBeenCalled()
  response.mockResolvedValueOnce({ data: { client_scan_id: row.id, status: 'synced' } })
  await queue.replay(true, vi.fn())
  expect(result).toHaveBeenCalledWith(row.id, expect.objectContaining({ status: 'synced' }))
  expect(await list()).toEqual([])
})

it('keeps the same committed capture across interrupted direct upload and replay', async () => {
  const capture = await enqueueScan(scan)
  if (capture.duplicate) throw Error('Unexpected duplicate')
  expect(await list()).toEqual([capture.row])
  response.mockRejectedValueOnce(Error('connection dropped'))
  expect((await uploadScan(client, capture.row))?.status).toBe('retryable')
  response.mockResolvedValueOnce({ data: { client_scan_id: capture.row.id, status: 'synced' } })
  expect((await replay()).synced).toBe(1)
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1])
  expect(await list()).toEqual([])
})

it('shares a pending direct upload with replay instead of sending the capture twice', async () => {
  await enqueueScan(scan)
  const [row] = await list()
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  response.mockImplementation(async () => {
    await waiting
    return { data: { client_scan_id: row.id, status: 'synced' } }
  })
  const direct = uploadScan(client, row)
  const replayed = vi.fn()
  const batch = flushPendingScans(client, 2, 1, 'officer', undefined, replayed)
  await list()
  release()
  await Promise.all([direct, batch])
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(replayed).toHaveBeenCalledWith(row, expect.objectContaining({ status: 'synced' }))
  expect(await list()).toEqual([])
  response.mockReset()
})

it('holds rule rejections outside bulk replay and permits a new capture or individual retry', async () => {
  await enqueueScan(scan)
  response.mockResolvedValueOnce({ error: { code: 'AT401', message: 'Session has not started yet' } })
  expect((await replay()).rejected).toBe(1)
  const [held] = await list()
  expect(held.status).toBe('rejected')
  await replay()
  expect(rpc).toHaveBeenCalledTimes(1)
  const later = { ...scan, scan_time: '2026-12-12T00:15:00Z' }
  expect((await enqueueScan(later)).duplicate).toBe(false)
  response.mockResolvedValueOnce({ data: { client_scan_id: held.id, status: 'duplicate' } })
  await uploadScan(client, held)
  expect(await list()).toMatchObject([later])
})

it('requires verified admin recovery and restores legacy captures once to the original officer', async () => {
  const old = { ...scan, auth_user_id: undefined, id: crypto.randomUUID(), status: 'queued' }
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('digits-offline', 3)
    req.onupgradeneeded = () => req.result.createObjectStore('pending_scans', { keyPath: 'id' }).add(old)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => { req.result.close(); resolve() }
  })
  const [row] = await readLegacyScans(1)
  expect(await readLegacyScans(2)).toEqual([])
  expect(await list()).toEqual([])
  const query = { eq: vi.fn().mockReturnThis(), single: async () => ({ data: { id: 2, auth_user_id: 'officer' } }) }
  const admin = { rpc: vi.fn().mockResolvedValueOnce({ data: false }).mockResolvedValue({ data: true }),
    from: () => ({ select: () => query }) } as unknown as SupabaseClient
  await expect(recoverLegacyScan(admin, row, 1)).rejects.toThrow('Administrator')
  await recoverLegacyScan(admin, row, 1, '9999002')
  expect(await list()).toMatchObject([{ ...scan, id: old.id }])
  expect(await readLegacyScans(1)).toEqual([])
  response.mockResolvedValueOnce({ data: { client_scan_id: old.id, status: 'synced' } })
  await replay()
  await expect(recoverLegacyScan(admin, row, 1, '9999002')).rejects.toThrow()
  expect(await list()).toEqual([])
})

it('pauses automatic replay even during a session refresh but permits deliberate replay', async () => {
  await enqueueScan(scan)
  const [row] = await list()
  const paused = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  await flushPendingScans(client, 2, 1, 'officer', paused)
  expect(rpc).not.toHaveBeenCalled()
  expect(await list()).toEqual([row])
  response.mockResolvedValueOnce({ data: { client_scan_id: row.id, status: 'needs_review' } })
  expect((await replay()).needs_review).toBe(1)
  expect(await list()).toEqual([])
})

it('serializes concurrent captures on the Manila date across UTC midnight', async () => {
  const results = await Promise.all([enqueueScan(scan), enqueueScan({ ...scan, scan_time: '2026-12-12T00:01:00Z' })])
  expect(results.filter(r => r.duplicate)).toHaveLength(1)
  await enqueueScan({ ...scan, session_type: 'am_out' })
  expect(await list()).toHaveLength(2)
})

it('isolates officer, tenant and Auth identity when listing and syncing', async () => {
  await enqueueScan(scan)
  for (const [user, org, uid] of [[3, 1, 'other'], [2, 4, 'officer'], [2, 1, 'other']] as const) {
    expect(await listPendingScans(user, org, uid)).toEqual([])
    await flushPendingScans(client, user, org, uid)
  }
  expect(rpc).not.toHaveBeenCalled()
  await expect(listPendingScans(null, null, null)).rejects.toThrow()
  expect(await list()).toHaveLength(1)
})

it('rejects a transaction aborted after add succeeds', async () => {
  const add = IDBObjectStore.prototype.add
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(function (this: IDBObjectStore, value) {
    const request = add.call(this, value)
    request.onsuccess = () => this.transaction.abort()
    return request
  })
  await expect(enqueueScan(scan)).rejects.toThrow()
  expect(await list()).toEqual([])
})

it('propagates storage read failures', async () => {
  vi.stubGlobal('indexedDB', { open() { throw Error('storage unavailable') } })
  await expect(list()).rejects.toThrow('storage unavailable')
})

it('preserves capture after interruption and unrelated duplicate errors until specific confirmation', async () => {
  await enqueueScan(scan)
  const [row] = await list()
  response.mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate record_id' } })
    .mockResolvedValueOnce({ data: { client_scan_id: row.id, status: 'duplicate' } })
  expect((await replay()).retryable).toBe(1)
  expect((await replay()).retryable).toBe(1)
  expect((await list())[0]).toMatchObject({ ...scan, id: row.id, attempts: 2 })
  expect((await replay()).duplicate).toBe(1)
  expect(await list()).toEqual([])
})

it('requires a matching durable receipt before removing a completed-event scan', async () => {
  await enqueueScan(scan)
  const [row] = await list()
  response.mockResolvedValueOnce({ data: { client_scan_id: 'other', status: 'synced' } })
  expect((await replay()).retryable).toBe(1)
  response.mockResolvedValueOnce({ data: { client_scan_id: row.id, status: 'needs_review' } })
  expect((await replay()).needs_review).toBe(1)
  expect(await list()).toEqual([])
  expect(rpc).toHaveBeenCalledWith('record_scan', expect.objectContaining({p_client_scan_id:row.id, p_scanned_by:2, p_org_id:1, p_scan_time:scan.scan_time}))
  await enqueueScan({ ...scan, session_type: 'am_out' })
  response.mockResolvedValueOnce({ data: { status: 'synced', client_scan_id: (await list())[0].id } })
  expect((await replay()).synced).toBe(1)
  expect(await list()).toEqual([])
})
