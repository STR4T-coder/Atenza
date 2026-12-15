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

// One filter per camera run. Repeated frames extend the quiet period, even
// during an upload. A different student never has to wait for that period.
export function createCameraFilter() {
  let lastKey = ''
  let lastSeen = -Infinity
  return (text: string, busy: boolean, now = performance.now()): QrPayload | null | undefined => {
    const payload = parseQrPayload(text)
    const key = payload ? JSON.stringify([payload.eventId, payload.studentId]) : `invalid:${text}`
    if (key === lastKey && (busy || now - lastSeen < 1200)) {
      lastSeen = now
      return undefined
    }
    if (busy) return undefined
    lastKey = key
    lastSeen = now
    return payload
  }
}
