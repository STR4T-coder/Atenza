import { expect, it } from 'vitest'
import { manilaDate, manilaTimestamp } from './attendanceDate'

it('uses the Philippine event day between local midnight and UTC midnight', () => {
  expect(manilaDate(new Date('2026-12-12T15:59:59Z'))).toBe('2026-12-12')
  expect(manilaDate(new Date('2026-12-12T16:00:00Z'))).toBe('2026-12-13')
  expect(manilaDate(new Date('2026-12-12T18:09:10Z'))).toBe('2026-12-13')
})

it('formats Postgres and browser captures on the same Philippine day without shifting legacy times', () => {
  const text = manilaTimestamp('2026-12-12 19:10:46.505131+00')
  expect(text).toMatch(/^2026-12-13 0?3:10:46\s+AM PHT$/i)
  expect(manilaTimestamp('2026-12-13T03:10:46+08:00')).toBe(text)
  expect(manilaTimestamp('2026-12-12T19:10:46.505Z')).toBe(text)
  expect(manilaTimestamp('07:30')).toBe('07:30')
  expect(manilaTimestamp(null)).toBe('')
})
