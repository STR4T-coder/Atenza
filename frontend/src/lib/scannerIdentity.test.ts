import { afterEach, expect, it, vi } from 'vitest'
import { cachedScanner, cacheScanner, scannerFor } from './scannerIdentity'
import type { UserProfile } from './types'

const profile = { id: 2, org_id: 3, auth_user_id: 'officer', is_admin: 0, is_verified: 1, is_active: 1,
  email: 'test@example.com' } as UserProfile

afterEach(() => vi.unstubAllGlobals())

it('restores only local queue coordinates for the same login and forgets them on revocation', () => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: store.get.bind(store), setItem: store.set.bind(store), removeItem: store.delete.bind(store) })
  cacheScanner(scannerFor('officer', profile, ['Secretary']))
  expect(cachedScanner('other')).toBeNull()
  expect(cachedScanner('officer')).toEqual({ id: 2, org_id: 3, auth_user_id: 'officer' })
  expect([...store.values()].join('')).not.toContain('test@example.com')
  cacheScanner(scannerFor('officer', profile, []))
  expect(cachedScanner('officer')).toBeNull()
})

it('declines inactive, unverified and mismatched profiles even with an officer role', () => {
  for (const change of [{ is_active: 0 }, { is_verified: 0 }, { auth_user_id: 'other' }]) {
    expect(scannerFor('officer', { ...profile, ...change }, ['Secretary'])).toBeNull()
  }
})
