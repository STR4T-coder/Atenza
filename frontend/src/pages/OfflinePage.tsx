import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { flushPendingScans, listPendingScans, onNetworkChange, type PendingScan } from '../lib/offline'
import { btnPrimary, card, flash, flashSuccess, link, muted, pageTitle, table, tableRow, tableWrap, thMuted } from '../lib/ui'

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
      <h2 className={`${pageTitle} mb-4`}>
        {online ? 'Online' : 'Offline'}
      </h2>
      <p className={muted}>{online ? 'You are back online.' : 'You are offline. Scans can still be queued.'}</p>

      <div className={`${card} my-4`}>
        <h3>Queued scans ({pending.length})</h3>
        {result && <div role="status" className={`${flash} ${flashSuccess}`}>{result}</div>}
        {pending.length === 0 ? (
          <p className={muted}>Nothing queued.</p>
        ) : (
          <>
            <div className={`${tableWrap} mb-4`}>
              <table className={table}>
                <thead>
                  <tr>
                    <th scope="col" className={thMuted}>Student</th>
                    <th scope="col" className={thMuted}>Event</th>
                    <th scope="col" className={thMuted}>Session</th>
                    <th scope="col" className={thMuted}>Scanned at</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((p) => (
                    <tr key={p.id} className={tableRow}>
                      <td>{p.student_id}</td>
                      <td>{p.event_id}</td>
                      <td>{p.session_type}</td>
                      <td>{p.scan_time.replace('T', ' ').slice(0, 19)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className={btnPrimary} type="button" onClick={replay} disabled={flushing || !online} aria-busy={flushing} aria-label={flushing ? 'Replaying scans' : undefined}>
              {flushing ? <span className="spinner" /> : 'Replay now'}
            </button>
          </>
        )}
      </div>

      <Link to="/scan" className={link}>&larr; Back to scanning</Link>
    </div>
  )
}
