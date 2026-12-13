import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { sanctionReport, type SanctionRow } from '../lib/sanctionReport'
import { tableWrap } from '../lib/ui'

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const money = (cents: number) => pesos.format(cents / 100)

async function loadReport(orgId: number, signal: AbortSignal) {
  // Students can read their own rows. Never present a personal subset as an org report.
  const permission = await supabase.rpc('can_manage_sanctions').abortSignal(signal)
  if (permission.error || permission.data !== true) throw new Error('Could not verify sanctions access. Refresh to try again.')
  const rows: SanctionRow[] = []
  let cursor = 0
  while (true) {
    const { data, error } = await supabase.from('sanctions')
      .select('id,event_id,amount,status,events(event_name,event_date)')
      .eq('org_id', orgId).gt('id', cursor).order('id').limit(500).abortSignal(signal).returns<SanctionRow[]>()
    if (error) throw new Error(error.message)
    if (!data.length) break
    const next = data[data.length - 1].id
    if (next <= cursor) throw new Error('Could not load the complete sanctions report.')
    rows.push(...data)
    cursor = next
  }
  return sanctionReport(rows)
}

export default function SanctionAnalytics({ orgId }: { orgId: number }) {
  const [report, setReport] = useState<ReturnType<typeof sanctionReport> | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadReport(orgId, signal).then(result => {
      if (!signal.aborted) setReport(result)
    }).catch(err => {
      if (!signal.aborted) setError(err.message || 'Could not load sanctions.')
    })
    return () => controller.abort()
  }, [orgId, revision])

  const total = report ? report.collected + report.outstanding : 0
  const rate = report && total ? report.collected / total * 100 : 0
  return <div className="analytics-page finance-report">
    <section className="welcome-section">
      <div>
        <div className="kicker">Finance</div>
        <h1>Sanctions analytics</h1>
        <p className="welcome-sub">Current payment status across all events in your organization.</p>
      </div>
      <div className="header-actions">
        <button type="button" className="btn" disabled={!error && !report} onClick={() => {
          setReport(null)
          setError('')
          setRevision(n => n + 1)
        }}><RefreshCw /> Refresh</button>
        <Link className="btn btn-primary" to="/sanctions">Manage sanctions</Link>
      </div>
    </section>
    {error ? <p role="alert" className="flash-message flash-danger">{error}</p>
      : !report ? <p role="status">Loading sanctions…</p>
      : !report.events.length ? <p className="empty-state">No sanctions have been issued yet.</p>
      : <>
        <section className="stats-grid" aria-label="Sanction totals">
          <div className="admin-stat-card"><span className="stat-label">Total assessed</span><strong className="stat-value">{money(total)}</strong><small>{report.paid + report.unpaid} issued</small></div>
          <div className="admin-stat-card"><span className="stat-label">Collected</span><strong className="stat-value">{money(report.collected)}</strong><small>{report.paid} paid</small></div>
          <div className="admin-stat-card"><span className="stat-label">Outstanding</span><strong className="stat-value">{money(report.outstanding)}</strong><small>{report.unpaid} unpaid</small></div>
          <div className="admin-stat-card"><span className="stat-label">Collection rate</span><strong className="stat-value">{total ? `${rate.toFixed(1)}%` : '—'}</strong><progress aria-label="Share of assessed amount collected" value={rate} max={100} /></div>
        </section>
        <section className="events-section">
          <div className="section-header"><h2>Collections by event</h2><span className="small muted">Newest events first</span></div>
          <div className={`table-responsive ${tableWrap}`}>
            <table>
              <thead><tr><th>Event</th><th>Paid / unpaid</th><th>Assessed</th><th>Collected</th><th>Outstanding</th></tr></thead>
              <tbody>{report.events.map(event => <tr key={event.id}>
                <th scope="row">{event.name}<small>{event.date} · {event.id}</small></th>
                <td>{event.paid} / {event.unpaid}</td>
                <td>{money(event.collected + event.outstanding)}</td>
                <td>{money(event.collected)}</td>
                <td>{money(event.outstanding)}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      </>}
  </div>
}
