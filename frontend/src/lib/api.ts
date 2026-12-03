import { supabase } from './supabase'

const rawBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim() ?? ''

/** Base URL of the Hono API (Cloudflare Worker). Empty when not configured. */
export const apiBase = rawBase.replace(/\/+$/, '')
export const apiConfigured = apiBase.length > 0

async function bearerHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/**
 * Call the Hono backend with the current Supabase access token. The Worker
 * verifies the JWT and re-checks permissions in the database, so privileged
 * operations never rely on the service-role key reaching the browser.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!apiConfigured) throw new Error('API backend is not configured')

  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(await bearerHeader()),
      ...(init.headers as Record<string, string> | undefined),
    },
  })

  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }

  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${response.status}`
    throw new Error(message)
  }

  return body as T
}
