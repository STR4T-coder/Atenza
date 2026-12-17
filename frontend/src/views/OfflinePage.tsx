import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CircleCheck, RefreshCw } from 'lucide-react'
import { SESSION_LABELS } from '../lib/types'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { tableWrap } from '../lib/ui'
import { useScanSync } from '../context/ScanSync'
import type { ScannerIdentity } from '../lib/scannerIdentity'
import { manilaTimestamp } from '../lib/attendanceDate'
import ScanReviews from '../components/ScanReviews'
import {
  listPendingScans,
  legacyProject,
  crossProject,
  readLegacyScans,
  recoverLegacyScan,
  type LegacyScan,
  type PendingScan,
  type ScanStatus,
} from '../lib/offline'

const STATUS_LABEL: Record<ScanStatus, string> = {
  queued: 'Queued',
  retryable: 'Retryable',
  needs_review: 'Needs review',
  rejected: 'Not recorded',
}

const STATUS_VARIANT: Record<ScanStatus, string> = {
  queued: 'badge-muted',
  retryable: 'badge-warning',
  needs_review: 'badge-warning',
  rejected: 'badge-warning',
}

export default function OfflinePage() {
  const { scanner } = useAuth()
  return scanner && <Queue key={`${scanner.auth_user_id}:${scanner.org_id}:${scanner.id}`} owner={scanner} />
}

function Queue({ owner }: { owner: ScannerIdentity }) {
  const { profile, profileUnavailable, refreshProfile } = useAuth()
  const { auth_user_id: uid, id: currentUserId, org_id: currentOrgId } = owner
  const { online, canSend, offlineMode, syncing, message, revision, queueRevision, getQueue, replay } = useScanSync()
  const { hash, key } = useLocation()
  const [readError, setReadError] = useState('Reading queue…')
  const [pending, setPending] = useState<PendingScan[]>([])
  const [legacy, setLegacy] = useState<LegacyScan[]>([])
  const [legacyError, setLegacyError] = useState('')
  const replayable = pending.filter(p => p.status === 'queued' || p.status === 'retryable').length
  const attention = pending.length - replayable
  const [working, setWorking] = useState(false)
  const flushing = working || syncing
  const [reviewRevision, setReviewRevision] = useState(0)
  const [result, setResult] = useState<{
    kind: 'ok' | 'warn' | 'err'
    text: string
  } | null>(null)

  useEffect(() => {
    if (!legacyProject || !currentOrgId || !canSend || !profile?.is_admin) return
    void readLegacyScans(currentOrgId).then(setLegacy).catch(() => {
      setLegacyError('Could not check this browser for older scans. Keep browser data and contact an administrator.')
    })
  }, [currentOrgId, canSend, profile?.is_admin])

  const refresh = useCallback(async () => {
    try {
      setPending(await listPendingScans(currentUserId, currentOrgId, uid))
      setReadError('')
    } catch (e) { setReadError(`Unable to read queue: ${String(e)}`) }
  }, [currentOrgId, currentUserId, uid])

  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh, queueRevision])

  // The sidebar targets server reviews; the scanner's Review & Sync link
  // opens the local queue instead. Re-selecting the active link works too.
  useEffect(() => {
    const target = hash === '#reviews' && canSend ? 'reviews' : 'queued-scans'
    document.getElementById(target)?.scrollIntoView({ block: 'start' })
  }, [hash, key, canSend])

  async function recover(row: LegacyScan) {
    const officer = crossProject ? window.prompt(`Verify the original officer #${row.scanned_by} against your records. Enter their student ID in the current project.`)?.trim() : undefined
    if (crossProject && !officer) return
    if (!window.confirm(`Confirm that organization #${row.org_id}, event ${row.event_id} and student ${row.student_id} match your records. Restore to officer ${officer ?? row.scanned_by}?`)) return
    setWorking(true)
    setLegacyError('')
    try {
      const target = await recoverLegacyScan(supabase, row, currentOrgId, officer)
      setLegacy(old => old.filter(item => item.id !== row.id))
      setResult({ kind: 'ok', text: `Restored ${row.student_id}. Officer #${target} must sign in on this browser and replay the scan.` })
      await refresh()
    } catch (error) {
      setLegacyError(`Original scan retained. Check for an existing queued scan. ${String(error)}`)
    } finally {
      setWorking(false)
    }
  }

  async function retryRejected(rejected: PendingScan) {
    const queue = getQueue()
    if (!queue) {
      return
    }
    setWorking(true)
    setResult(null)
    try {
      const receipt = await queue.retry(rejected)
      if (receipt) setResult('reason' in receipt
        ? { kind: 'warn', text: `Still held for review: ${receipt.reason}` }
        : { kind: receipt.status === 'synced' || receipt.status === 'duplicate' ? 'ok' : 'warn',
            text: `${rejected.student_id}: ${receipt.status.replace('_', ' ')}.` })
    } catch (e) {
      setResult({ kind: 'err', text: `Replay interrupted: ${String(e)}` })
    } finally {
      setReviewRevision(v => v + 1)
      setWorking(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">{online ? 'Online' : 'Offline'}</div>
          <h1>Scan Reviews</h1>
          <p>Local queue · {profile?.student_id ?? `Officer #${currentUserId}`} · Org #{currentOrgId} · This browser only</p>
          {offlineMode && <p className="badge badge-warning">Offline Mode ON · Automatic sync paused. Replay now uploads saved scans when connected.</p>}
          <p className="welcome-sub">
            {canSend
              ? 'Replay queued scans. Completed events require independent administrator review.'
              : 'Local scans are available. Uploads require an online officer check.'}
          </p>
          {online && profileUnavailable && <button className="btn btn-secondary" onClick={() => void refreshProfile()}>Retry verification</button>}
        </div>
        <div className="header-actions">
          <Link to="/scan" className="btn btn-primary">Go to Scanner</Link>
          <Link to="/" className="btn btn-ghost">Dashboard</Link>
        </div>
      </section>

      <section id="queued-scans" className="events-section" style={{ scrollMarginTop: 90 }}>
        <div className="section-header">
          <h2>Queued scans</h2>
          <div className="queue-totals" role="status">
            <span className="badge badge-muted">{readError ? '—' : replayable} pending</span>
            {!readError && attention > 0 && <span className="badge badge-warning">{attention} need attention</span>}
          </div>
        </div>

        {legacyError && <p role="alert">{legacyError}</p>}
        {legacy.length > 0 && <div className="flash-message flash-warning">
          <strong>Older scans found on this device</strong>
          <p>These scans have no verified login. Keep this browser’s data and have an administrator check the original officer and attendance history before recovery.</p>
          {!!profile?.is_admin && <details>
            <summary>Review {legacy.length} older scans for this organization</summary>
            <ul>{legacy.map(row => <li key={row.id}>
              Officer #{row.scanned_by} · {row.student_id} · {row.event_id} · {SESSION_LABELS[row.session_type] ?? row.session_type} · {manilaTimestamp(row.scan_time)}{' '}
              <button type="button" className="btn btn-sm btn-secondary" disabled={!canSend || flushing}
                onClick={() => void recover(row)}>Restore to officer queue</button>
            </li>)}</ul>
          </details>}
        </div>}

        <div role="status">{syncing ? 'Checking saved scans…' : message}</div>
        {result && (
          <div
            className={`flash-message flash-${result.kind === 'ok' ? 'success' : result.kind === 'err' ? 'danger' : 'warning'}`}
            role="status"
            style={{ marginBottom: 12 }}
          >
            {result.text}
          </div>
        )}

        {readError ? <div role="status">{readError} <button onClick={refresh}>Retry read</button></div> : pending.length === 0 ? (
          <div className="empty-state">
            <CircleCheck aria-hidden="true" />
            <p>No pending scans for this account and organization.</p>
          </div>
        ) : (
          <>
            <div className={`table-responsive ${tableWrap}`} style={{ marginBottom: 12 }}>
              <table className="admin-table scan-queue-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Event</th>
                    <th>Session</th>
                    <th>Captured at</th>
                    <th>Status</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Student">{p.student_id}</td>
                      <td data-label="Event">{p.event_id}</td>
                      <td data-label="Session">{SESSION_LABELS[p.session_type] ?? p.session_type}</td>
                      <td data-label="Captured" className="small muted">{manilaTimestamp(p.scan_time)}</td>
                      <td data-label="Status">
                        <span className={`badge ${STATUS_VARIANT[p.status]}`} title={p.error_message || ''}>
                          {p.error_message === 'Attendance only recorded on the event date' ? 'Check date' : STATUS_LABEL[p.status]}
                        </span>
                      </td>
                      <td className="small muted scan-queue-reason">
                        {p.error_message === 'Attendance only recorded on the event date'
                          ? 'Scan and event dates differ (PHT). Confirm the event date with an admin before replaying.'
                          : p.error_message || '—'}
                        {p.status === 'rejected' && <div>
                          Correct the issue before retrying, or scan again for a new capture time.
                          <button type="button" className="btn btn-sm btn-secondary" aria-label={`Retry original scan for ${p.student_id}, ${SESSION_LABELS[p.session_type] ?? p.session_type}`} disabled={flushing || !canSend}
                            onClick={() => void retryRejected(p)}>Retry original scan</button>
                        </div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => { setResult(null); void replay(true) }}
              disabled={flushing || !canSend || !replayable}
              aria-busy={flushing}
            >
              <RefreshCw aria-hidden="true" /> {syncing ? 'Replaying…' : 'Replay now'}
            </button>
            <p className="small muted" style={{ marginTop: 8 }}>
              Replay skips rejected scans. They stay on this device for individual review.
            </p>
          </>
        )}
      </section>

      {canSend && <ScanReviews key={key} org={currentOrgId} officer={currentUserId} revision={revision + reviewRevision} />}
      <section className="events-section" style={{ background: 'var(--gold-soft)', borderColor: 'var(--gold-border)' }}>
        <h3 style={{ color: 'var(--maroon)', fontSize: 14, fontWeight: 800, marginBottom: 6 }}>How offline mode works</h3>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>
          📷 <strong>Scan QR</strong> still works — scans queue in IndexedDB with their original timestamp
          and the capturing officer's attribution.<br />
          🔄 <strong>Replay now</strong> uploads queued scans when connected, even with Offline Mode on. If the event has since been
          completed, a different administrator must verify the capture before it counts.<br />
          🗄️ Duplicate scans are detected by student + event + session + date and reported as duplicates.
        </p>
      </section>
    </div>
  )
}
