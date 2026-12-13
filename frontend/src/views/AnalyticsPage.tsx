import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canManageSanctions, canUseOfficerTools, FINANCE_ROLES, isRepresentativeOnly } from '../lib/types'
import { Link, useSearchParams } from 'react-router-dom'
import SanctionAnalytics from './SanctionAnalytics'
import { manilaDate } from '../lib/attendanceDate'
import { tableWrap } from '../lib/ui'
import { CalendarDays, CircleCheck, Clock3, Download, Printer, RefreshCw, ScanLine, TrendingUp } from 'lucide-react'

interface AnalyticsData {
  events: { event_id: string; event_name: string; event_date: string; scans: number; present: number; late: number }[]
  sections: { section: string; cnt: number; present: number }[]
  daily: { d: string; cnt: number }[]
  sessions: { session_type: string; cnt: number; present: number; late: number }[]
  personal: { total: number; present: number } | null
  is_officer: boolean
}

function lastTwoWeeks(rows: AnalyticsData['daily']) {
  const counts = new Map(rows.map(row => [row.d, row.cnt]))
  const today = Date.parse(manilaDate())
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today - (13 - i) * 86400000).toISOString().slice(0, 10)
    return { d, cnt: counts.get(d) ?? 0 }
  })
}

function DailyLine({ days, peak }: { days: AnalyticsData['daily']; peak: number }) {
  const [selected, setSelected] = useState(days.length - 1)
  const ceiling = Math.ceil(peak / 4) * 4
  const points = days.map(({ cnt }, i) => `${i * 100 / (days.length - 1)},${100 - cnt * 100 / ceiling}`).join(' ')
  const active = days[selected]
  return (
    <div className="daily-line">
      <output>{active.d} · {active.cnt} {active.cnt === 1 ? 'scan' : 'scans'}</output>
      <div className="line-plot">
        {[0, 1, 2, 3, 4].map(tick => (
          <div className="line-rule" key={tick} style={{ bottom: `${tick * 25}%` }}><span>{ceiling * tick / 4}</span></div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`0,100 ${points} 100,100`} fill="currentColor" opacity=".09" />
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        {days.map(({ d, cnt }, i) => (
          <button type="button" key={d} aria-label={`${d}: ${cnt} scans`} aria-pressed={selected === i}
            style={{ left: `${100 * i / (days.length - 1)}%` }}
            onMouseEnter={() => setSelected(i)} onFocus={() => setSelected(i)} onClick={() => setSelected(i)}>
            <i style={{ bottom: `${100 * cnt / ceiling}%` }} />
            {[0, 4, 9, 13].includes(i) && <span>{d.slice(5).replace('-', '/')}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

function StatusPie({ present, late }: { present: number; late: number }) {
  const total = present + late
  if (!total) return <p className="small muted">No present or late scans yet.</p>
  const share = 100 * present / total
  return (
    <div className="status-split">
      <div className="status-pie" aria-hidden="true" style={{ background: `conic-gradient(var(--maroon) ${share}%, var(--gold) 0)` }} />
      <div>
        <strong>{total.toLocaleString()} {total === 1 ? 'scan' : 'scans'}</strong>
        <p><i className="hbar-fill present" />Present <b>{share.toFixed(1)}%</b></p>
        <span className="small muted">{present.toLocaleString()} present</span>
        <p><i className="hbar-fill late" />Late <b>{(100 - share).toFixed(1)}%</b></p>
        <span className="small muted">{late.toLocaleString()} late</span>
      </div>
    </div>
  )
}

function predict(daily: AnalyticsData['daily']) {
  if (daily.filter(day => day.cnt > 0).length < 3) return null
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
  return { trend, next_3 }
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
  const [params] = useSearchParams()
  if (!profile || !canManageSanctions(profile, roles)) return <AttendanceAnalytics />
  const finance = roles.some(role => FINANCE_ROLES.includes(role))
  const view = params.get('view')
  const sanctions = view === 'sanctions' || (view !== 'attendance' && finance)
  return <>
    <nav className="header-actions" aria-label="Analytics reports" style={{ marginBottom: 20 }}>
      <Link className={`btn ${sanctions ? 'btn-primary' : ''}`} aria-current={sanctions ? 'page' : undefined} to="?view=sanctions">Sanctions</Link>
      <Link className={`btn ${!sanctions ? 'btn-primary' : ''}`} aria-current={!sanctions ? 'page' : undefined} to="?view=attendance">Attendance</Link>
    </nav>
    {sanctions ? <SanctionAnalytics key={`${profile.id}:${profile.org_id}`} orgId={profile.org_id} /> : <AttendanceAnalytics />}
  </>
}

function AttendanceAnalytics() {
  const { profile, roles } = useAuth()
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [sessionEvents, setSessionEvents] = useState<{ has_am_session: number; has_pm_session: number }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const representative = isRepresentativeOnly(profile, roles)
  const canReport = canUseOfficerTools(profile, roles) && !representative
  const officer = canReport && data?.is_officer === true

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [report, sessions] = await Promise.all([
        supabase.rpc('analytics_data'),
        canReport ? supabase.from('events').select('has_am_session, has_pm_session').in('status', ['upcoming', 'active']) : null,
      ])
      if (report.error || !report.data) throw new Error(report.error?.message || 'No analytics returned.')
      if (sessions?.error) throw new Error(sessions.error.message)
      setData(report.data as AnalyticsData)
      setSessionEvents(sessions?.data ?? [])
    } catch (err) {
      setData(null)
      setError(err instanceof Error ? err.message : 'Unable to load analytics. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [canReport])

  useEffect(() => {
    if (!representative) void load()
  }, [load, representative])

  const daily = useMemo(() => lastTwoWeeks(data?.daily ?? []), [data])
  const pred = predict(daily)
  const maxDaily = Math.max(...daily.map(d => d.cnt))
  const recent = (data?.events ?? []).filter(e => e.scans > 0).slice(-8).reverse()
  const maxEvent = Math.max(1, ...recent.map(e => e.present + e.late))
  const maxSection = Math.max(1, ...(data?.sections ?? []).map(s => s.cnt))
  const totalScans = (data?.events ?? []).reduce((a, e) => a + e.scans, 0)
  const totalPresent = (data?.events ?? []).reduce((a, e) => a + e.present, 0)
  const totalLate = (data?.events ?? []).reduce((a, e) => a + e.late, 0)
  const multiSession = sessionEvents.filter((e) => e.has_am_session && e.has_pm_session).length

  function exportCsv() {
    if (!officer || !data) return
    const rows = [
      ['Event', 'Event ID', 'Date', 'Scans', 'Present', 'Late'],
      ...data.events.map((e) => [e.event_name, e.event_id, e.event_date, e.scans, e.present, e.late]),
    ]
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `analytics-${manilaDate()}.csv`)
  }

  function exportPdf() {
    if (!officer || !data) return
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

  if (representative || error?.includes('Class Representatives'))
    return (
      <div className="empty-state">
        <p>Representatives only have scanner access.</p>
      </div>
    )

  return (
    <div className="analytics-page">
      <section className="welcome-section">
        <div>
          <div className="kicker">Analytics Dashboard</div>
          <h1>Attendance trends</h1>
          <p className="welcome-sub">{canReport ? 'Counts include individual time-in and time-out scans.' : 'Your personal event attendance.'}</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw />{loading ? 'Loading…' : 'Refresh'}
          </button>
          {officer && <>
          <button className="btn btn-primary" type="button" onClick={exportCsv} disabled={loading || !data.events.length}>
            <Download /> CSV
          </button>
          <button className="btn btn-ghost" type="button" onClick={exportPdf} disabled={loading || !data.events.length}>
            <Printer /> PDF
          </button>
          </>}
        </div>
      </section>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      {!data ? (
        loading && <p className="small muted" role="status">Loading analytics…</p>
      ) : (
        <>
          {!officer && data.personal && (
            <section className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon"><CircleCheck /></div>
                <div className="stat-info">
                  <span className="stat-value">{data.personal.present}</span>
                  <span className="stat-label">Events Present</span>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><CalendarDays /></div>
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
                <div className="stat-icon"><CalendarDays /></div>
                <div className="stat-info">
                  <span className="stat-value">{data.events.length}</span>
                  <span className="stat-label">Events Tracked</span>
                </div>
              </div>
              <div className="stat-card stat-present">
                <div className="stat-icon"><ScanLine /></div>
                <div className="stat-info">
                  <span className="stat-value">{totalScans}</span>
                  <span className="stat-label">Total Scans</span>
                </div>
              </div>
              <div className="stat-card stat-incomplete">
                <div className="stat-icon"><Clock3 /></div>
                <div className="stat-info">
                  <span className="stat-value">{multiSession}</span>
                  <span className="stat-label">Active or upcoming AM + PM events</span>
                </div>
              </div>
              <div className="stat-card stat-late">
                <div className="stat-icon"><TrendingUp /></div>
                <div className="stat-info">
                  <span className="stat-value" style={{ fontSize: 15 }}>
                    {pred ? pred.next_3.join(' → ') : 'Not enough data'}
                  </span>
                  <span className="stat-label">Estimated scans · next 3 days</span>
                </div>
              </div>
            </section>
          )}

          {officer && (
            <div className="analytics-panel-grid">
              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Daily scans</h2>
                  <span className="small muted">Last 14 days · Manila</span>
                </div>
                {maxDaily === 0 ? (
                  <p className="small muted">No scans in the last 14 days.</p>
                ) : (
                  <DailyLine days={daily} peak={maxDaily} />
                )}
                <p className="small muted" style={{ marginTop: 8 }}>
                  {pred
                    ? `Scan volume is ${pred.trend}. Estimates use a linear trend over 14 days, including days without scans.`
                    : 'Forecasts need at least three days with scans.'}
                </p>
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Scan status</h2>
                  <span className="small muted">All events</span>
                </div>
                <StatusPie present={totalPresent} late={totalLate} />
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Recent events</h2>
                  <span className="small muted"><i className="hbar-fill present" /> Present / <i className="hbar-fill late" /> Late</span>
                </div>
                {recent.length === 0 ? (
                  <p className="small muted">No events with scans yet.</p>
                ) : (
                  <div className="hbar-chart">
                    {recent.map((e) => {
                      return (
                        <div className="hbar-row" key={e.event_id}>
                          <span className="hbar-label" title={e.event_name}>{e.event_name}</span>
                          <div className="hbar-track">
                            <div className="hbar-fill present" style={{ width: `${(e.present / maxEvent) * 100}%` }} />
                            <div className="hbar-fill late" style={{ width: `${(e.late / maxEvent) * 100}%` }} />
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
                  <h2>Scans by section</h2>
                  <span className="small muted">Total · Present</span>
                </div>
                {data.sections.length === 0 ? (
                  <p className="small muted">No section data.</p>
                ) : (
                  <div className="hbar-chart">
                    {data.sections.map((s) => {
                      return (
                        <div className="hbar-row" key={s.section}>
                          <span className="hbar-label">{s.section}</span>
                          <div className="hbar-track">
                            <div className="hbar-fill present" style={{ width: `${(s.cnt / maxSection) * 100}%` }} />
                          </div>
                          <span className="small muted">{s.cnt} · {s.present}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              <section className="events-section analytics-panel">
                <div className="section-header">
                  <h2>Session totals</h2>
                </div>
                <div className="small muted" style={{ lineHeight: 1.6 }}>
                  <strong style={{ color: 'var(--maroon)' }}>{multiSession}</strong> of{' '}
                  <strong>{sessionEvents.length}</strong> active/upcoming events are multi-session (AM + PM).
                </div>
                <hr className="divider" />
                <div>
                  {!data.sessions.length && <p className="small muted">No session scans yet.</p>}
                  {data.sessions.map((s) => (
                    <div key={s.session_type} className="session-row small muted">
                      <strong>{s.session_type.replaceAll('_', ' ')}</strong>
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
                <h2>Event breakdown</h2>
                <span className="small muted">Sorted by date</span>
              </div>
              <div className={`table-responsive ${tableWrap}`}>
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
