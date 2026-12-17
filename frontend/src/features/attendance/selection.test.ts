import { afterEach, expect, it, vi } from 'vitest'
import { restoreSelection, saveSelection } from './selection'

const owner = { id: 2, org_id: 1, auth_user_id: 'officer' }
const selected = { event: 'meeting', date: '2026-12-15', session: 'pm_out' }
afterEach(() => vi.unstubAllGlobals())

it('preserves the entire prior selection after an interrupted write and scopes it to the owner', () => {
  const store = new Map<string, string>()
  const setItem = vi.fn((key: string, value: string) => store.set(key, value))
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem })
  saveSelection(owner, selected)
  setItem.mockImplementationOnce(() => { throw Error('quota') })
  expect(() => saveSelection(owner, { event: 'other', date: '2026-12-16', session: 'am_in' })).toThrow()
  expect(restoreSelection(owner)).toEqual(selected)
  expect(restoreSelection({ ...owner, org_id: 3 }).event).toBe('')
  expect(restoreSelection({ ...owner, auth_user_id: 'other' }).event).toBe('')
})

it('reads the previous format and refuses an invalid session', () => {
  const key = `digits-scan-selected-event:${import.meta.env.VITE_SUPABASE_URL}:1:2:officer`
  const store = new Map([[key, selected.event], [`${key}:meeting:date`, selected.date], [`${key}:session`, selected.session]])
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null })
  expect(restoreSelection(owner)).toEqual(selected)
  store.set(`${key}:session`, 'unknown')
  expect(restoreSelection(owner).event).toBe('')
})
