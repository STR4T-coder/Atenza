import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import type { SupabaseClient } from '@supabase/supabase-js'
import { enqueueScan, listPendingScans, flushPendingScans } from './offline'

const scan = { org_id: 1, scanned_by: 2, auth_user_id: 'officer', student_id: '1234567',
  event_id: 'demo', session_type: 'am_in', scan_time: '2026-12-11T23:59:00Z' }
const list = () => listPendingScans(2, 1, 'officer')
const response = vi.fn()
const rpc = vi.fn(() => ({ setHeader: response }))
const client = { rpc, auth: { getSession: async () => ({ data: { session: { user: { id: 'officer' } } } }) } } as unknown as SupabaseClient
const replay = () => flushPendingScans(client, 2, 1, 'officer')

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals() })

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
