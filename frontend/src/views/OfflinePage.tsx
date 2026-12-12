import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { tableWrap } from '../lib/ui'
import { useOfflineMode } from '../lib/useOfflineMode'
import { manilaTimestamp } from '../lib/attendanceDate'
import ScanReviews from '../components/ScanReviews'
import {
  flushPendingScans,
  listPendingScans,
  onNetworkChange,
  type PendingScan,
  type ScanStatus,
} from '../lib/offline'

const STATUS_LABEL: Record<ScanStatus, string> = {
  queued: 'Queued',
  retryable: 'Retryable',
  needs_review: 'Needs review',
}

const STATUS_VARIANT: Record<ScanStatus, string> = {
  queued: 'badge-muted',
  retryable: 'badge-warning',
  needs_review: 'badge-warning',
}

export default function OfflinePage() {
  const { user, profile, roles } = useAuth()
  if (!user || profile?.auth_user_id !== user.id || (!profile.is_admin && !roles.length)) {
    return <p>Sign in with your officer account to review scans.</p>
  }
  return <Queue key={`${user.id}:${profile.org_id}:${profile.id}`} uid={user.id} />
}

function Queue({ uid }: { uid: string }) {
  const { profile } = useAuth()
  const { hash, key } = useLocation()
  const [readError, setReadError] = useState('Reading queue…')
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState<PendingScan[]>([])
  const [flushing, setFlushing] = useState(false)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{
    kind: 'ok' | 'warn' | 'err'
    text: string
  } | null>(null)

  const currentUserId = profile?.id ?? null
  const currentOrgId = profile?.org_id ?? null
  const { enabled: offlineMode } = useOfflineMode(uid, currentOrgId, currentUserId)

  const refresh = useCallback(async () => {
    try {
      setPending(await listPendingScans(currentUserId, currentOrgId, uid))
      setReadError('')
    } catch (e) { setReadError(`Unable to read queue: ${String(e)}`) }
  }, [currentOrgId, currentUserId, uid])

  useEffect(() => {
    void refresh()
    const unsub = onNetworkChange((o) => {
      setOnline(o)
      if (o) void refresh()
    })
    window.addEventListener('focus', refresh)
    return () => { unsub(); window.removeEventListener('focus', refresh) }
  }, [refresh])

  // The sidebar targets server reviews; the scanner's Review & Sync link
  // opens the local queue instead. Re-selecting the active link works too.
  useEffect(() => {
    const target = hash === '#reviews' && online ? 'reviews' : 'queued-scans'
    document.getElementById(target)?.scrollIntoView({ block: 'start' })
  }, [hash, key, online])

  async function replay() {
    setFlushing(true)
    setResult(null)
    try {
      const { synced, duplicate, needs_review, dismissed, retryable } =
        await flushPendingScans(supabase, currentUserId, currentOrgId, uid)
      setResult({
        kind: retryable || needs_review || dismissed ? 'warn' : 'ok',
        text: `Synced ${synced}, duplicates ${duplicate}, retry ${retryable}, sent for review ${needs_review}, dismissed ${dismissed}.`,
      })
    } catch (e) {
      setResult({ kind: 'err', text: `Replay interrupted: ${String(e)}` })
    } finally {
      await refresh()
      setRevision(v => v + 1)
      setFlushing(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">{online ? 'Online' : 'Offline'}</div>
          <h1>Scan Reviews</h1>
          <p>Local queue · {profile?.student_id} · Org #{currentOrgId} · This browser only</p>
          {offlineMode && <p className="badge badge-warning">Offline Mode ON · Automatic sync paused. Replay now uploads saved scans when connected.</p>}
          <p className="welcome-sub">
            {online
              ? 'Replay queued scans. Completed events require independent administrator review.'
              : 'The app shell is cached. You can still scan QR codes — they queue locally.'}
          </p>
        </div>
        <div className="header-actions">
          <Link to="/scan" className="btn btn-primary">Go to Scanner</Link>
          <Link to="/" className="btn btn-ghost">Dashboard</Link>
        </div>
      </section>

      <section id="queued-scans" className="events-section" style={{ scrollMarginTop: 90 }}>
        <div className="section-header">
          <h2>Queued scans</h2>
          <span className="badge badge-muted">{readError ? '—' : pending.length} pending</span>
        </div>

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
            <div className="empty-state-icon">✅</div>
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
                      <td>{p.student_id}</td>
                      <td>{p.event_id}</td>
                      <td>{p.session_type}</td>
                      <td className="small muted">{manilaTimestamp(p.scan_time)}</td>
                      <td>
                        <span className={`badge ${STATUS_VARIANT[p.status]}`} title={p.error_message || ''}>
                          {p.error_message === 'Attendance only recorded on the event date' ? 'Check date' : STATUS_LABEL[p.status]}
                        </span>
                      </td>
                      <td className="small muted scan-queue-reason">
                        {p.error_message === 'Attendance only recorded on the event date'
                          ? 'Scan and event dates differ (PHT). Confirm the event date with an admin before replaying.'
                          : p.error_message || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void replay()}
              disabled={flushing || !online}
              aria-busy={flushing}
            >
              {flushing ? 'Replaying…' : '🔄 Replay now'}
            </button>
            <p className="small muted" style={{ marginTop: 8 }}>
              Scans stay on this device until the server confirms a result or accepts them for review.
            </p>
          </>
        )}
      </section>

      {online && currentOrgId && currentUserId && <ScanReviews key={key} org={currentOrgId} officer={currentUserId} revision={revision} />}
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
