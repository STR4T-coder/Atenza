import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/index'
import type { Env } from '../src/env'

const env: Env = {
  ALLOWED_ORIGINS: 'https://digits-attendance.pages.dev',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
}

const app = createApp()

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubFetchQueue(responses: Array<Response | (() => Response)>) {
  return vi.fn(async (..._args: unknown[]) => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch call')
    return typeof next === 'function' ? next() : next
  })
}

const authorized = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }

const validScan = {
  qr_data: JSON.stringify({ studentId: '1234567', eventId: 'EVT-1', name: 'Doe, Jane' }),
  event_id: 'EVT-1',
  session_type: 'am_in',
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('public routes', () => {
  it('serves a health check', async () => {
    const response = await app.request('/health', undefined, env)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  it('serves assetlinks payload only when configured', async () => {
    const empty = await app.request('/.well-known/assetlinks.json', undefined, env)
    expect(await empty.json()).toEqual([])

    const configured = await app.request(
      '/.well-known/assetlinks.json',
      undefined,
      { ...env, ANDROID_SHA256_CERT_FINGERPRINT: 'AA:BB' },
    )
    const body = (await configured.json()) as Array<{ target: { sha256_cert_fingerprints: string[] } }>
    expect(body[0]?.target.sha256_cert_fingerprints).toEqual(['AA:BB'])
  })

  it('answers CORS preflight for allowed origins only', async () => {
    const allowed = await app.request('/api/scan-qr', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://digits-attendance.pages.dev',
        'Access-Control-Request-Method': 'POST',
      },
    }, env)
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://digits-attendance.pages.dev')

    const denied = await app.request('/api/scan-qr', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://unrelated.pages.dev',
        'Access-Control-Request-Method': 'POST',
      },
    }, env)
    expect(denied.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('scan routes', () => {
  it('rejects requests without a bearer token', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.request('/api/scan-qr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validScan),
    }, env)

    expect(response.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('records a scan through record_scan', async () => {
    const fetchMock = stubFetchQueue([
      jsonResponse({ id: 'auth-1', email: 'officer@digits.edu.ph' }),
      jsonResponse({
        status: 'ok',
        student_name: 'Doe, Jane',
        section: 'A',
        session_type: 'am_in',
        attendance_status: 'Present',
      }),
    ])
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.request('/api/scan-qr', {
      method: 'POST',
      headers: authorized,
      body: JSON.stringify(validScan),
    }, env)

    expect(response.status).toBe(200)
    const body = (await response.json()) as { success: boolean; status: string }
    expect(body.success).toBe(true)
    expect(body.status).toBe('Present')

    const urls = fetchMock.mock.calls.map((args) => String(args[0]))
    expect(urls.some((url) => url.endsWith('/auth/v1/user'))).toBe(true)
    expect(urls.some((url) => url.includes('/rest/v1/rpc/record_scan'))).toBe(true)
  })

  it('reports duplicate scans as 409', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchQueue([
        jsonResponse({ id: 'auth-1' }),
        jsonResponse({ message: 'Already scanned for am_in' }, 400),
      ]),
    )

    const response = await app.request('/api/scan-qr', {
      method: 'POST',
      headers: authorized,
      body: JSON.stringify(validScan),
    }, env)

    expect(response.status).toBe(409)
    const body = (await response.json()) as { already_scanned: boolean }
    expect(body.already_scanned).toBe(true)
  })

  it('replays a batch and separates duplicates from failures', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchQueue([
        jsonResponse({ id: 'auth-1' }),
        jsonResponse({ student_name: 'Doe, Jane', session_type: 'am_in', attendance_status: 'Present' }),
        jsonResponse({ message: 'Already scanned for am_in' }, 400),
        jsonResponse({ message: 'Event closed' }, 400),
      ]),
    )

    const response = await app.request('/api/scan-qr/batch', {
      method: 'POST',
      headers: authorized,
      body: JSON.stringify({
        scans: [
          validScan,
          { ...validScan, qr_data: JSON.stringify({ studentId: '7654321', eventId: 'EVT-1' }) },
          { ...validScan, qr_data: JSON.stringify({ studentId: '1111111', eventId: 'EVT-1' }) },
        ],
      }),
    }, env)

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      synced: number
      failed: number
      synced_indexes: number[]
      already_scanned_indexes: number[]
    }
    expect(body.synced).toBe(1)
    expect(body.synced_indexes).toEqual([0])
    expect(body.already_scanned_indexes).toEqual([1])
    expect(body.failed).toBe(1)
  })
})

describe('admin deletion', () => {
  it('deletes the profile and its auth identity', async () => {
    const fetchMock = stubFetchQueue([
      jsonResponse({ id: 'auth-1', email: 'admin@digits.edu.ph' }),
      jsonResponse(true),
      jsonResponse([{ auth_user_id: 'target-auth-id', student_id: '1234567' }]),
      jsonResponse(true),
      new Response(null, { status: 204 }),
    ])
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.request('/api/admin/users/42/delete', {
      method: 'POST',
      headers: authorized,
    }, env)

    expect(response.status).toBe(200)
    const body = (await response.json()) as { ok: boolean; authDeleted: boolean }
    expect(body.ok).toBe(true)
    expect(body.authDeleted).toBe(true)

    const urls = fetchMock.mock.calls.map((args) => String(args[0]))
    expect(urls.some((url) => url.endsWith('/auth/v1/admin/users/target-auth-id'))).toBe(true)
  })

  it('refuses non-admin callers', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchQueue([jsonResponse({ id: 'auth-1' }), jsonResponse(false)]),
    )

    const response = await app.request('/api/admin/users/42/delete', {
      method: 'POST',
      headers: authorized,
    }, env)

    expect(response.status).toBe(403)
  })

  it('returns 404 when the profile does not exist', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchQueue([
        jsonResponse({ id: 'auth-1' }),
        jsonResponse(true),
        jsonResponse([]),
      ]),
    )

    const response = await app.request('/api/admin/users/42/delete', {
      method: 'POST',
      headers: authorized,
    }, env)

    expect(response.status).toBe(404)
  })
})
