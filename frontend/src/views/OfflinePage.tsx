import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { flushPendingScans, listPendingScans, onNetworkChange, type PendingScan } from '../lib/offline'

export default function OfflinePage() {
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState<PendingScan[]>([])
  const [flushing, setFlushing] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setPending(await listPendingScans())
  }, [])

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
    const { replayed, duplicates, failed } = await flushPendingScans(supabase)
    setResult(`Replayed ${replayed}, duplicates dropped ${duplicates}, failed ${failed}.`)
    setFlushing(false)
    void refresh()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Offline-first</div>
          <h1>{online ? '🌐 Back online' : '📴 You are offline'}</h1>
          <p className="welcome-sub">
            {online
              ? 'Replay queued scans to sync them with the server.'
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
          <div className="flash-message flash-success" role="status" style={{ marginBottom: 12 }}>{result}</div>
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
                    <th>Scanned at</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((p) => (
                    <tr key={p.id}>
                      <td>{p.student_id}</td>
                      <td>{p.event_id}</td>
                      <td>{p.session_type}</td>
                      <td className="small muted">{p.scan_time.replace('T', ' ').slice(0, 19)}</td>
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
          </>
        )}
      </section>

      <section className="events-section" style={{ background: 'var(--gold-soft)', borderColor: 'var(--gold-border)' }}>
        <h3 style={{ color: 'var(--maroon)', fontSize: 14, fontWeight: 800, marginBottom: 6 }}>How offline mode works</h3>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>
          📷 <strong>Scan QR</strong> still works — scans queue in IndexedDB with their original timestamp.
          <br />
          🔄 <strong>Sync</strong> replays queued scans once you are back online, preserving the original scan time.
          <br />
          🗄️ Duplicate scans are dropped and surfaced in the duplicate-review queue.
        </p>
      </section>
    </div>
  )
}
