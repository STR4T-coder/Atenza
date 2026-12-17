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
  it('only accepts the configured Pages site', () => {
    const production = ['https://digits-attendance.pages.dev']
    expect(isAllowedOrigin(production[0], production)).toBe(true)
    expect(isAllowedOrigin('https://atenza-staging.pages.dev', production)).toBe(false)
    expect(isAllowedOrigin('https://preview.digits-attendance.pages.dev', production)).toBe(false)
    expect(isAllowedOrigin('https://anything.test', ['*'])).toBe(false)
    expect(isAllowedOrigin('null', ['null'])).toBe(false)
  })

  it('requires explicit local development origins', () => {
    expect(isAllowedOrigin('http://localhost:4321', ['http://localhost:4321'])).toBe(true)
    expect(isAllowedOrigin('http://localhost:4321', [])).toBe(false)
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
