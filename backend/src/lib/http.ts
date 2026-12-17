/** Parse a comma-separated ALLOWED_ORIGINS value. */
export function parseOrigins(raw?: string): string[] {
  return (raw ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
}

export function isAllowedOrigin(origin: string | undefined | null, allowed: string[]): boolean {
  return !!origin && origin !== 'null' && origin !== '*' && allowed.includes(origin)
}

export function getBearerToken(header: string | undefined | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  const token = match?.[1]?.trim()
  return token ? token : null
}
