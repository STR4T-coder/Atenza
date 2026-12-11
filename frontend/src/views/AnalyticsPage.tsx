import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canUseOfficerTools } from '../lib/types'

interface AnalyticsData {
  events: { event_id: string; event_name: string; event_date: string; scans: number; present: number; late: number }[]
  sections: { section: string; cnt: number; present: number }[]
  daily: { d: string; cnt: number }[]
  sessions: { session_type: string; cnt: number; present: number; late: number }[]
  personal: { total: number; present: number } | null
  is_officer: boolean
}

interface Prediction {
  slope: number
  trend: string
  next_3: number[]
  method: string
}

function predict(daily: { d: string; cnt: number }[]): Prediction {
  if (!daily || daily.length < 3)
    return { slope: 0, trend: 'insufficient data', next_3: [0, 0, 0], method: 'moving_average' }
  const n = daily.length
  const xs = daily.map((_, i) => i)
  const ys = daily.map((r) => r.cnt)
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  const slope = num / (den || 1)
  const intercept = my - slope * mx
  const next_3 = [1, 2, 3].map((i) => Math.max(0, Math.round(slope * (n - 1 + i) + intercept)))
  const trend = slope > 0.5 ? 'increasing' : slope < -0.5 ? 'decreasing' : 'stable'
  return { slope: Math.round(slope * 100) / 100, trend, next_3, method: 'linear_regression(14d)' }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function AnalyticsPage() {
  const { profile, roles } = useAuth()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [sessionEvents, setSessionEvents] = useState<{ has_am_session: number; has_pm_session: number }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const officer = canUseOfficerTools(profile, roles)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [{ data: payload, error: e }, sessionRes] = await Promise.all([
      supabase.rpc('analytics_data'),
      supabase.from('events').select('has_am_session, has_pm_session, status').in('status', ['upcoming', 'active']),
    ])
    if (e) setError(e.message)
    else setData(payload as AnalyticsData)
    setSessionEvents((sessionRes.data ?? []) as { has_am_session: number; has_pm_session: number }[])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const pred = useMemo(() => (data?.daily ? predict(data.daily) : null), [data?.daily])
  const maxDaily = Math.max(1, ...(data?.daily ?? []).map((d) => d.cnt))
  const totalScans = (data?.events ?? []).reduce((a, e) => a + e.scans, 0)
  const totalPresent = (data?.events ?? []).reduce((a, e) => a + e.present, 0)
  const multiSession = sessionEvents.filter((e) => e.has_am_session && e.has_pm_session).length

  function exportCsv() {
    if (!data) return
    const rows = [
      ['Event', 'Event ID', 'Date', 'Scans', 'Present', 'Late'],
      ...data.events.map((e) => [e.event_name, e.event_id, e.event_date, e.scans, e.present, e.late]),
    ]
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `analytics-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  function exportPdf() {
    if (!data) return
    const win = window.open('', '_blank')
    if (!win) {
      setError('Allow pop-ups to open the printable report.')
      return
    }
    const body = data.events
      .map(
        (e) =>
          `<tr><td>${escapeHtml(e.event_name)}</td><td>${escapeHtml(e.event_id)}</td><td>${escapeHtml(e.event_date)}</td>` +
          `<td>${e.scans}</td><td>${e.present}</td><td>${e.late}</td></tr>`
      )
      .join('')
    win.document.write(`<!doctype html><html><head><title>DIGITS Analytics</title>
      <style>body{font-family:system-ui,sans-serif;padding:24px;color:#1a1520}h1{color:#800020}
      table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #d8cac0;padding:6px;text-align:left}
      th{background:#800020;color:#ffd700}</style></head><body>
      <h1>DIGITS Analytics Report</h1>
      <p>Total scans: ${totalScans} • Present: ${totalPresent}</p>
      <table><thead><tr><th>Event</th><th>ID</th><th>Date</th><th>Scans</th><th>Present</th><th>Late</th></tr></thead>
      <tbody>${body || '<tr><td colspan="6">No events.</td></tr>'}</tbody></table>
      <script>window.onload=function(){window.print()}</script></body></html>`)
    win.document.close()
  }

  if (error && error.includes('Class Representatives'))
    return (
      <div className="empty-state">
        <div className="empty-state-icon">🔒</div>
        <p>Class Representatives only have scanner access.</p>
      </div>
    )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Analytics Dashboard</div>
          <h1>📈 Visual Trends &amp; Predictions</h1>
          <p className="welcome-sub">Offline-first • Supabase • Maroon &amp; Gold • Multi-session aware</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void load()} disabled={loading}>
            {loading ? '⏳ Loading…' : '🔄 Load Analytics'}
          </button>
          <button className="btn btn-primary" type="button" onClick={exportCsv} disabled={!data}>
            ⬇ Excel Report
          </button>
          <button className="btn btn-ghost" type="button" onClick={exportPdf} disabled={!data}>
            ⬇ PDF Report
          </button>
        </div>
      </section>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      {!data ? (
        <p className="small muted">Loading analytics…</p>
      ) : (
        <>
          {!officer && data.personal && (
            <section className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div className="stat-info">
                  <span className="stat-value">{data.personal.present}</span>
                  <span className="stat-label">Events Present</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📊</div>
                <div className="stat-info">
                  <span className="stat-value">{data.personal.total}</span>
                  <span className="stat-label">Events Tracked</span>
                </div>
              </div>
            </section>
          )}

          {officer && (
            <section className="stats-grid" aria-label="Analytics KPIs">
              <div className="stat-card">
                <div className="stat-icon">📅</div>
                <div className="stat-info">
                  <span className="stat-value">{data.events.length}</span>
                  <span className="stat-label">Events Tracked</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🟢</div>
                <div className="stat-info">
                  <span className="stat-value">{totalScans}</span>
                  <span className="stat-label">Total Scans</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">🔀</div>
                <div className="stat-info">
                  <span className="stat-value">{multiSession}</span>
                  <span className="stat-label">Multi-Session Events</span>
                </div>
              </div>
              <div className="stat-card" style={{ borderColor: 'var(--gold-border)' }}>
                <div className="stat-icon" style={{ background: 'var(--gold-soft)', borderColor: 'var(--gold-border)' }}>🤖</div>
                <div className="stat-info">
                  <span className="stat-value" style={{ fontSize: 15 }}>
                    {pred ? pred.next_3.join(' → ') : 'Not loaded'}
                  </span>
                  <span className="stat-label">ML Prediction (next 3 days)</span>
                </div>
              </div>
            </section>
          )}

          {officer && (
            <div className="analytics-panel-grid">
              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Daily Scans — Last 14 Days</h2>
                  <span className="badge badge-muted">Trend line</span>
                </div>
                {data.daily.length === 0 ? (
                  <p className="small muted">No scans in the last 14 days.</p>
                ) : (
                  <div className="bar-chart" aria-label="Daily scans chart">
                    {data.daily.map((d) => (
                      <div key={d.d} className="bar-col" title={`${d.d}: ${d.cnt} scans`}>
                        <div className="bar" style={{ height: `${Math.max(4, (d.cnt / maxDaily) * 170)}px` }} />
                        <span className="bar-label">{d.d.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="small muted" style={{ marginTop: 8 }}>
                  {pred
                    ? `Prediction slope ${pred.slope} — ${pred.trend} trend. Use Excel/PDF exports for full audit.`
                    : 'Not enough data to predict trends.'}
                </p>
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Events Attendance</h2>
                  <span className="badge badge-muted">Present vs Late</span>
                </div>
                {data.events.length === 0 ? (
                  <p className="small muted">No events yet.</p>
                ) : (
                  <div className="hbar-chart">
                    {data.events.slice(0, 8).map((e) => {
                      const max = Math.max(1, e.present, e.late)
                      return (
                        <div className="hbar-row" key={e.event_id}>
                          <span className="hbar-label" title={e.event_name}>{e.event_name}</span>
                          <div className="hbar-track">
                            <div className="hbar-fill present" style={{ width: `${(e.present / max) * 100}%` }} />
                            <div className="hbar-fill late" style={{ width: `${(e.late / max) * 100}%` }} />
                          </div>
                          <span className="small muted">{e.present}/{e.late}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Section Breakdown</h2>
                  <span className="small muted">Top 10 sections</span>
                </div>
                {data.sections.length === 0 ? (
                  <p className="small muted">No section data.</p>
                ) : (
                  <div className="hbar-chart">
                    {data.sections.map((s) => {
                      const max = Math.max(1, s.cnt)
                      return (
                        <div className="hbar-row" key={s.section}>
                          <span className="hbar-label">{s.section}</span>
                          <div className="hbar-track">
                            <div className="hbar-fill present" style={{ width: `${(s.cnt / max) * 100}%` }} />
                          </div>
                          <span className="small muted">{s.cnt} · {s.present}p</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Multi-Session Insight</h2>
                  <span className="badge badge-muted">AM / PM</span>
                </div>
                <div className="small muted" style={{ lineHeight: 1.6 }}>
                  <strong style={{ color: 'var(--maroon)' }}>{multiSession}</strong> of{' '}
                  <strong>{sessionEvents.length}</strong> active/upcoming events are multi-session (AM + PM).
                  <br />
                  Each session has independent windows:{' '}
                  <span className="session-pill am">AM Time-In/Cutoff</span>{' '}
                  <span className="session-pill pm">PM Time-In/Cutoff</span>.
                  <br />
                  Exports include Date, Timestamp, Name, Section sorted by surname per session.
                </div>
                <hr className="divider" />
                <div className="ml-panel-box">
                  <p className="small" style={{ margin: 0, fontWeight: 700, color: 'var(--maroon)' }}>
                    🤖 ML — Attendance Prediction
                  </p>
                  <p className="small muted" style={{ margin: '6px 0 0' }}>
                    {pred
                      ? `Method: ${pred.method} • Slope: ${pred.slope} • Trend: ${pred.trend} • Next 3 days forecast: ${pred.next_3.join(', ')}`
                      : 'Awaiting at least 3 days of scan data.'}
                  </p>
                </div>
                <div style={{ marginTop: 12 }}>
                  <div className="section-header" style={{ marginTop: 8 }}>
                    <h3 style={{ fontSize: 12 }}>Session Totals</h3>
                  </div>
                  {data.sessions.map((s) => (
                    <div key={s.session_type} className="small muted" style={{ display: 'flex', gap: 10, marginBottom: 4 }}>
                      <span style={{ minWidth: 60 }}>{s.session_type}</span>
                      <span>{s.cnt} scans · {s.present} present · {s.late} late</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {officer && (
            <section className="events-section">
              <div className="section-header">
                <h2>📋 Event Table</h2>
                <span className="small muted">Sorted by date</span>
              </div>
              <div className="table-responsive">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Date</th>
                      <th>Scans</th>
                      <th>Present</th>
                      <th>Late</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.length === 0 ? (
                      <tr><td colSpan={5} className="small muted" style={{ textAlign: 'center', padding: 18 }}>No events yet</td></tr>
                    ) : (
                      data.events.map((e) => (
                        <tr key={e.event_id}>
                          <td>
                            <strong>{e.event_name}</strong>
                            <br />
                            <span className="small muted">{e.event_id}</span>
                          </td>
                          <td>{e.event_date}</td>
                          <td>{e.scans}</td>
                          <td><span className="status-badge status-present">{e.present}</span></td>
                          <td><span className="status-badge status-late">{e.late}</span></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
