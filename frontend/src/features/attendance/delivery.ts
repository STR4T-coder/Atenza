import type { SupabaseClient } from '@supabase/supabase-js'
import type { Outcome, PendingScan } from '../../lib/offline'
import type { ScannerIdentity } from '../../lib/scannerIdentity'
import { coordinateReplay, enqueueScan, flushPendingScans, uploadScan } from '../../lib/offline'

type Input = Pick<PendingScan, 'student_id' | 'event_id' | 'session_type' | 'scan_time'>
export type DeliveryResult = Outcome | { status: 'queued' | 'uncertain' }

export function attendanceQueue(client: SupabaseClient, owner: ScannerIdentity, options: {
  blocked: () => boolean
  paused: () => boolean
  changed: () => void
  result: (id: string, outcome: DeliveryResult) => void
}) {
  const { id: officer, org_id: org, auth_user_id: uid } = owner
  const autoPaused = () => options.blocked() || options.paused()

  async function capture(input: Input, saved: (id: string, status: 'alreadyQueued' | 'queued' | 'sending') => void) {
    const entry = await enqueueScan({ ...input, scanned_by: officer, org_id: org, auth_user_id: uid })
    options.changed()
    if (entry.duplicate) {
      saved(entry.id, 'alreadyQueued')
      return
    }
    const { row } = entry
    if (autoPaused()) {
      saved(row.id, 'queued')
      return
    }
    saved(row.id, 'sending')
    // Capture completes at local commit. Slow delivery must not extend the camera cooldown.
    void uploadScan(client, row, autoPaused).then(
      outcome => options.result(row.id, outcome ?? { status: 'queued' }),
      () => options.result(row.id, { status: 'uncertain' }),
    ).finally(options.changed)
  }

  async function retry(row: PendingScan) {
    if (options.blocked() || row.status !== 'rejected' || row.scanned_by !== officer ||
        row.org_id !== org || row.auth_user_id !== uid) {
      throw Error('Reconnect as the capturing officer to retry this scan.')
    }
    try {
      return await uploadScan(client, row, options.blocked)
    } finally {
      options.changed()
    }
  }

  async function replay(manual: boolean, started: () => void) {
    const stop = manual ? options.blocked : autoPaused
    if (stop()) {
      return
    }
    return coordinateReplay(`${uid}:${org}:${officer}`, async () => {
      started()
      try {
        return await flushPendingScans(client, officer, org, uid, stop, (row, outcome) => options.result(row.id, outcome))
      } finally {
        options.changed()
      }
    })
  }
  return { capture, retry, replay }
}
