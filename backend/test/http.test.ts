import { describe, expect, it } from 'vitest'
import { getBearerToken, isAllowedOrigin, parseOrigins } from '../src/lib/http'

describe('parseOrigins', () => {
  it('splits, trims and drops empty entries', () => {
    expect(parseOrigins(' https://a.test , ,https://b.test ')).toEqual([
      'https://a.test',
      'https://b.test',
    ])
  })

  it('returns an empty list for missing values', () => {
    expect(parseOrigins(undefined)).toEqual([])
  })
})

describe('isAllowedOrigin', () => {
  it('allows explicit origins and wildcard', () => {
    expect(isAllowedOrigin('https://a.test', ['https://a.test'])).toBe(true)
    expect(isAllowedOrigin('https://anything.test', ['*'])).toBe(true)
  })

  it('allows localhost dev ports and Cloudflare Pages previews', () => {
    expect(isAllowedOrigin('http://localhost:4321', [])).toBe(true)
    expect(isAllowedOrigin('http://127.0.0.1:5000', [])).toBe(true)
    expect(isAllowedOrigin('https://atenza.pages.dev', [])).toBe(true)
    expect(isAllowedOrigin('https://409df56a.atenza.pages.dev', [])).toBe(true)
  })

  it('rejects unrelated origins and missing values', () => {
    expect(isAllowedOrigin('https://evil.test', [])).toBe(false)
    expect(isAllowedOrigin(undefined, [])).toBe(false)
  })
})

describe('getBearerToken', () => {
  it('parses a bearer header case-insensitively', () => {
    expect(getBearerToken('Bearer abc.def')).toBe('abc.def')
    expect(getBearerToken('bearer  abc  ')).toBe('abc')
  })

  it('rejects missing or malformed headers', () => {
    expect(getBearerToken(undefined)).toBeNull()
    expect(getBearerToken('Basic abc')).toBeNull()
    expect(getBearerToken('Bearer   ')).toBeNull()
  })
})
