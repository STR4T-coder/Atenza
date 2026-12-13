import QRCode from 'qrcode'
import type { AttendanceEvent, UserProfile } from './types'

export interface QrPayload {
  studentId: string
  name: string
  section: string
  eventId: string
  eventName: string
  timestamp: string
}

// Payload format mirrors the Python qrcode payload (photo omitted on purpose —
// base64 photos exceed QR capacity and the scan flow never reads it).
export function buildQrPayload(profile: UserProfile, event: Pick<AttendanceEvent, 'event_id' | 'event_name'>): QrPayload {
  return {
    studentId: profile.student_id,
    name: `${profile.last_name}, ${profile.first_name}`,
    section: profile.section,
    eventId: event.event_id,
    eventName: event.event_name,
    timestamp: new Date().toISOString(),
  }
}

export function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 320,
    color: { dark: '#800020', light: '#FFD700' },
  })
}

export function parseQrPayload(text: string): QrPayload | null {
  try {
    const obj = JSON.parse(text) as QrPayload
    if (
      typeof obj.studentId === 'string' &&
      typeof obj.eventId === 'string' &&
      typeof obj.eventName === 'string'
    ) {
      return obj
    }
  } catch {
    // not JSON — unsupported QR content
  }
  return null
}
