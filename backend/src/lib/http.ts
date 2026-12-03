const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
const PAGES_DEV_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*pages\.dev$/

/** Parse a comma-separated ALLOWED_ORIGINS value. */
export function parseOrigins(raw?: string): string[] {
  return (raw ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

/**
 * The API is authenticated with Supabase JWTs, so CORS is only a browser
 * convenience, not the security boundary. We still restrict callers to
 * localhost dev ports, Cloudflare Pages, and any explicit allow-list.
 */
export function isAllowedOrigin(origin: string | undefined | null, extra: string[]): boolean {
  if (!origin) return false
  if (extra.includes('*') || extra.includes(origin)) return true
  return LOCALHOST_ORIGIN.test(origin) || PAGES_DEV_ORIGIN.test(origin)
}

export function getBearerToken(header: string | undefined | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  const token = match?.[1]?.trim()
  return token ? token : null
}
