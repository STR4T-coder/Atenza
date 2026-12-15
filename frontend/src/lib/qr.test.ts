import { expect, it } from 'vitest'
import { createCameraFilter } from './qr'

const code = (studentId: string, timestamp = 'first') =>
  JSON.stringify({ studentId, eventId: 'school-day', eventName: 'School Day', timestamp })

it('keeps a held QR suppressed across a slow upload, then permits a deliberate rescan', () => {
  const read = createCameraFilter()
  expect(read(code('1234567'), false, 0)?.studentId).toBe('1234567')
  for (let t = 100; t <= 6000; t += 100) {
    expect(read(code('1234567', String(t)), t < 4000, t)).toBeUndefined()
  }
  expect(read(code('1234567'), false, 7500)?.studentId).toBe('1234567')
})

it('does not consume the next student while busy or impose a global cooldown', () => {
  const read = createCameraFilter()
  read(code('1234567'), false, 0)
  expect(read(code('9999999'), true, 100)).toBeUndefined()
  expect(read(code('9999999'), false, 200)?.studentId).toBe('9999999')
  expect(read(code('9999999'), false, 300)).toBeUndefined()
})

it('reports an invalid code once per presentation and resets when the camera restarts', () => {
  const read = createCameraFilter()
  expect(read('invalid', false, 0)).toBeNull()
  expect(read('invalid', false, 100)).toBeUndefined()
  expect(createCameraFilter()('invalid', false, 200)).toBeNull()
})
