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
  synced: 'Synced',
  duplicate: 'Duplicate',
  retryable: 'Retryable',
  needs_review: 'Needs review',
  failed: 'Failed',
}

const STATUS_VARIANT: Record<ScanStatus, string> = {
  queued: 'badge-muted',
  synced: 'badge-muted',
  duplicate: 'badge-muted',
  retryable: 'badge-warning',
  needs_review: 'badge-warning',
  failed: 'badge-muted',
}

const REASON_LABEL: Record<string, string> = {
  event_closed: 'Event was completed after capture',
  ownership_unverified: 'Captured by another officer',
}

export default function OfflinePage() {
  const { profile } = useAuth()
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
    setPending(await listPendingScans(currentOrgId === undefined ? undefined : currentOrgId))
  }, [currentOrgId])

  useEffect(() => {
    void refresh()
    const unsub = onNetworkChange((o) => {
      setOnline(o)
      if (o) void refresh()
    })
    return unsub
  }, [refresh])

  async function replay() {
    setFlushing(true)
    setResult(null)
    const { synced, duplicate, needs_review, failed, retryable, details } =
      await flushPendingScans(supabase, currentUserId, currentOrgId)
    setFlushing(false)
    void refresh()

    const total = synced + duplicate + needs_review + failed + retryable
    const lines = []
    if (synced) lines.push(`✔ ${synced} synced`)
    if (duplicate) lines.push(`↺ ${duplicate} duplicate (already recorded)`)
    if (needs_review) lines.push(`⚠ ${needs_review} need review`)
    if (retryable) lines.push(`⟳ ${retryable} retryable (kept queued)`)
    if (failed) lines.push(`✖ ${failed} failed`)

    if (lines.length === 0) {
      setResult({ kind: 'ok', text: 'Nothing queued.' })
    } else {
      const kind = failed || retryable || needs_review ? 'warn' : 'ok'
      setResult({
        kind,
        text: `Replayed ${total}: ${lines.join('; ')}. ${needs_review ? 'Open the review queue to act on pending items.' : ''}`,
      })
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
              ? 'Replay queued scans to sync them with the server. Scans whose event is now completed go to review.'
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
          <span className="badge badge-muted">{pending.length} pending</span>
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

        {pending.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">✅</div>
            <p><strong>Nothing queued</strong><br />Every scan has been synced with the server.</p>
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
                      <td className="small muted">{p.scan_time.replace('T', ' ').slice(0, 16)}</td>
                      <td>
                        <span className={`badge ${STATUS_VARIANT[p.status]}`} title={p.error_message || ''}>
                          {STATUS_LABEL[p.status]}
                        </span>
                      </td>
                      <td className="small muted">
                        {p.outcome_reason && REASON_LABEL[p.outcome_reason]
                          ? REASON_LABEL[p.outcome_reason]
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
              Local entries are removed only after a durable server outcome
              (synced, duplicate, or handed off for review). Retryable entries
              stay queued for the next sync attempt.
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
          completed, the scan is routed to review instead of being dropped.<br />
          🗄️ Duplicate scans are detected by student + event + session + date and reported as duplicates.
        </p>
      </section>
    </div>
  )
}
