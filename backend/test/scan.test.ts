import { describe, expect, it } from 'vitest'
import { parseScanRequest, ScanValidationError } from '../src/lib/scan'

const qr = (studentId: string, eventId: string) => JSON.stringify({ studentId, eventId })

function expectValidationError(fn: () => unknown, message: string) {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(ScanValidationError)
    expect((error as Error).message).toBe(message)
    return
  }
  throw new Error('Expected a ScanValidationError')
}

describe('parseScanRequest', () => {
  it('parses a valid QR payload', () => {
    expect(
      parseScanRequest({
        qr_data: qr('1234567', 'EVT-1'),
        event_id: 'EVT-1',
        session_type: 'pm_out',
        scan_time: '2026-12-03T08:15:00+08:00',
      }),
    ).toEqual({
      studentId: '1234567',
      eventId: 'EVT-1',
      sessionType: 'pm_out',
      scanTime: '2026-12-03T08:15:00+08:00',
    })
  })

  it('defaults the session type to am_in', () => {
    expect(
      parseScanRequest({ qr_data: qr('1234567', 'EVT-1'), event_id: 'EVT-1' }).sessionType,
    ).toBe('am_in')
  })

  it('requires QR data and event id', () => {
    expectValidationError(() => parseScanRequest({}), 'QR data and Event ID required')
  })

  it('rejects malformed QR JSON', () => {
    expectValidationError(
      () => parseScanRequest({ qr_data: '{nope', event_id: 'EVT-1' }),
      'Invalid QR code format',
    )
  })

  it('rejects a QR code for a different event', () => {
    expectValidationError(
      () => parseScanRequest({ qr_data: qr('1234567', 'EVT-2'), event_id: 'EVT-1' }),
      'QR code is for a different event',
    )
  })

  it('rejects unsafe student ids and invalid sessions', () => {
    expectValidationError(
      () => parseScanRequest({ qr_data: qr('../etc', 'EVT-1'), event_id: 'EVT-1' }),
      'Invalid student ID in QR code',
    )
    expectValidationError(
      () =>
        parseScanRequest({
          qr_data: qr('1234567', 'EVT-1'),
          event_id: 'EVT-1',
          session_type: 'lunch',
        }),
      'Invalid session type lunch',
    )
  })

  it('rejects an invalid scan_time', () => {
    expectValidationError(
      () =>
        parseScanRequest({
          qr_data: qr('1234567', 'EVT-1'),
          event_id: 'EVT-1',
          scan_time: 'not-a-date',
        }),
      'Invalid scan_time',
    )
  })
})
