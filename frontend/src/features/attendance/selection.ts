import { SESSION_TYPES } from '../../lib/types'
import type { ScannerIdentity } from '../../lib/scannerIdentity'

export interface Selection {
  event: string
  date: string
  session: string
}

function selectionKey(owner: ScannerIdentity) {
  return `digits-scan-selected-event:${import.meta.env.VITE_SUPABASE_URL}:${owner.org_id}:${owner.id}:${owner.auth_user_id}`
}

const empty = { event: '', date: '', session: 'am_in' }

export function restoreSelection(owner: ScannerIdentity): Selection {
  const key = selectionKey(owner)
  try {
    const record = localStorage.getItem(`${key}:selection-v2`)
    const event = record === null ? localStorage.getItem(key) : null
    const value: unknown = record === null ? {
      event: event ?? '',
      date: event ? localStorage.getItem(`${key}:${event}:date`) : '',
      session: localStorage.getItem(`${key}:session`) ?? 'am_in',
    } : JSON.parse(record)
    if (value && typeof value === 'object' && 'event' in value && typeof value.event === 'string' &&
        'date' in value && typeof value.date === 'string' && 'session' in value) {
      const session = SESSION_TYPES.find(type => type === value.session)
      if (session && (!value.event || /^\d{4}-\d{2}-\d{2}$/.test(value.date))) {
        return { event: value.event, date: value.date, session }
      }
    }
  } catch {
    // A missing or damaged selection must not guess which event to record.
    return empty
  }
  return empty
}

export function saveSelection(owner: ScannerIdentity, selection: Selection) {
  localStorage.setItem(`${selectionKey(owner)}:selection-v2`, JSON.stringify(selection))
}
