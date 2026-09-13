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
    <div>
      <h2 className="page-title">
        {online ? 'Online' : 'Offline'}
      </h2>
      <p className="muted">{online ? 'You are back online.' : 'You are offline. Scans can still be queued.'}</p>

      <div className="card" style={{ margin: '1rem 0' }}>
        <h3>Queued scans ({pending.length})</h3>
        {result && <div className="flash flash-success">{result}</div>}
        {pending.length === 0 ? (
          <p className="muted">Nothing queued.</p>
        ) : (
          <>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '1rem' }}>
              <thead>
                <tr>
                  <th className="muted" style={{ textAlign: 'left' }}>Student</th>
                  <th className="muted" style={{ textAlign: 'left' }}>Event</th>
                  <th className="muted" style={{ textAlign: 'left' }}>Session</th>
                  <th className="muted" style={{ textAlign: 'left' }}>Scanned at</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #333' }}>
                    <td>{p.student_id}</td>
                    <td>{p.event_id}</td>
                    <td>{p.session_type}</td>
                    <td>{p.scan_time.replace('T', ' ').slice(0, 19)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn btn-primary" type="button" onClick={replay} disabled={flushing || !online}>
              {flushing ? <span className="spinner" /> : 'Replay now'}
            </button>
          </>
        )}
      </div>

      <Link to="/scan" style={{ textDecoration: 'none' }}>&larr; Back to scanning</Link>
    </div>
  )
}