import { expect, it } from 'vitest'
import { manilaDate } from './attendanceDate'

it('uses the Philippine event day between local midnight and UTC midnight', () => {
  expect(manilaDate(new Date('2026-12-12T15:59:59Z'))).toBe('2026-12-12')
  expect(manilaDate(new Date('2026-12-12T16:00:00Z'))).toBe('2026-12-13')
  expect(manilaDate(new Date('2026-12-12T18:09:10Z'))).toBe('2026-12-13')
})
