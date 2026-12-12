import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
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
  const [readError, setReadError] = useState('Reading queue…')
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState<PendingScan[]>([])
  const [flushing, setFlushing] = useState(false)
  const [result, setResult] = useState<{
    kind: 'ok' | 'warn' | 'err'
    text: string
  } | null>(null)

  const currentUserId = profile?.id ?? null
  const currentOrgId = profile?.org_id ?? null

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

  async function replay() {
    setFlushing(true)
    setResult(null)
    try {
      const { synced, duplicate, needs_review, retryable } =
        await flushPendingScans(supabase, currentUserId, currentOrgId, uid)
      setResult({
        kind: retryable || needs_review ? 'warn' : 'ok',
        text: `Synced ${synced}, duplicates ${duplicate}, retry ${retryable}, local review ${needs_review}.`,
      })
    } catch (e) {
      setResult({ kind: 'err', text: `Replay interrupted: ${String(e)}` })
    } finally {
      await refresh()
      setFlushing(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Offline-first</div>
          <h1>{online ? '🌐 Back online' : '📴 You are offline'}</h1>
          <p className="welcome-sub">
            {online
              ? 'Replay queued scans. Closed-event scans stay on this device for review.'
              : 'The app shell is cached. You can still scan QR codes — they queue locally.'}
          </p>
        </div>
        <div className="header-actions">
          <Link to="/scan" className="btn btn-primary">Go to Scanner</Link>
          <Link to="/" className="btn btn-ghost">Dashboard</Link>
        </div>
      </section>

      <section className="events-section">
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
            <div className="table-responsive" style={{ marginBottom: 12 }}>
              <table className="admin-table">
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
                      <td className="small muted">{new Date(p.scan_time).toLocaleString('en-PH', {timeZone: 'Asia/Manila'})} PHT</td>
                      <td>
                        <span className={`badge ${STATUS_VARIANT[p.status]}`} title={p.error_message || ''}>
                          {STATUS_LABEL[p.status]}
                        </span>
                      </td>
                      <td className="small muted">
                        {p.error_message || '—'}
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
              Only confirmed scans and confirmed duplicates are removed. Keep this browser’s data until all local reviews are resolved.
            </p>
          </>
        )}
      </section>

      <section className="events-section" style={{ background: 'var(--gold-soft)', borderColor: 'var(--gold-border)' }}>
        <h3 style={{ color: 'var(--maroon)', fontSize: 14, fontWeight: 800, marginBottom: 6 }}>How offline mode works</h3>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>
          📷 <strong>Scan QR</strong> still works — scans queue in IndexedDB with their original timestamp
          and the capturing officer's attribution.<br />
          🔄 <strong>Sync</strong> replays queued scans once you are back online. If the event has since been
          completed, the scan stays on this device for review.<br />
          🗄️ Duplicate scans are detected by student + event + session + date and reported as duplicates.
        </p>
      </section>
    </div>
  )
}
