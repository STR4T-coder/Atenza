export const SESSION_TYPES = ['am_in', 'am_out', 'pm_in', 'pm_out'] as const
export type SessionType = (typeof SESSION_TYPES)[number]

export interface ScanRequest {
  qr_data?: unknown
  event_id?: unknown
  session_type?: unknown
  scan_time?: unknown
}

export interface ParsedScan {
  studentId: string
  eventId: string
  sessionType: SessionType
  scanTime?: string
}

export class ScanValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ScanValidationError'
  }
}

const STUDENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * Validate the legacy scan payload. QR data is the JSON string produced by
 * `lib/qr.ts` / the legacy UI: `{studentId, eventId, ...}`.
 */
export function parseScanRequest(input: ScanRequest): ParsedScan {
  const qrData = typeof input.qr_data === 'string' ? input.qr_data : ''
  const eventId = typeof input.event_id === 'string' ? input.event_id.trim() : ''
  if (!qrData || !eventId) throw new ScanValidationError('QR data and Event ID required')

  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(qrData) as Record<string, unknown>
  } catch {
    throw new ScanValidationError('Invalid QR code format')
  }
  if (!payload || typeof payload !== 'object') {
    throw new ScanValidationError('Invalid QR code format')
  }

  const studentId = typeof payload.studentId === 'string' ? payload.studentId.trim() : ''
  if (!studentId) throw new ScanValidationError('Invalid student ID in QR code')
  if (!STUDENT_ID_PATTERN.test(studentId)) {
    throw new ScanValidationError('Invalid student ID in QR code')
  }

  const qrEventId = typeof payload.eventId === 'string' ? payload.eventId : ''
  if (qrEventId !== eventId) throw new ScanValidationError('QR code is for a different event')

  const sessionType = typeof input.session_type === 'string' ? input.session_type : 'am_in'
  if (!SESSION_TYPES.includes(sessionType as SessionType)) {
    throw new ScanValidationError(`Invalid session type ${sessionType}`)
  }

  let scanTime: string | undefined
  if (input.scan_time !== undefined && input.scan_time !== null && input.scan_time !== '') {
    if (typeof input.scan_time !== 'string' || Number.isNaN(Date.parse(input.scan_time))) {
      throw new ScanValidationError('Invalid scan_time')
    }
    scanTime = input.scan_time
  }

  return { studentId, eventId, sessionType: sessionType as SessionType, scanTime }
}

export interface ScanRpcResult {
  status?: string
  student_name?: string
  section?: string
  session_type?: string
  attendance_status?: string
}
