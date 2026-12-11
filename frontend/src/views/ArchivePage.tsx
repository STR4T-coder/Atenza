import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canUseOfficerTools } from '../lib/types'

interface ArchivedEvent {
  event_id: string
  event_name: string
  event_date: string
  venue: string | null
  status: string
  has_am_session: number | boolean | null
  has_pm_session: number | boolean | null
}

interface Row {
  attendance_date: string | null
  scan_time: string | null
  student_name: string
  section: string
  session_type: string
  status: string
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

async function fetchEventRows(eventId: string): Promise<Row[]> {
  const { data, error } = await supabase
    .from('attendance')
    .select('attendance_date, scan_time, student_name, section, session_type, status')
    .eq('event_id', eventId)
    .order('student_name', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []) as Row[]
}

export default function ArchivePage() {
  const { profile, roles } = useAuth()
  const canManage = canUseOfficerTools(profile, roles)

  const [events, setEvents] = useState<ArchivedEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!profile) return
    setLoading(true)
    supabase
      .from('events')
      .select('event_id, event_name, event_date, venue, status, has_am_session, has_pm_session')
      .in('status', ['completed', 'cancelled'])
      .order('event_date', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) setError(e.message)
        else setEvents((data ?? []) as ArchivedEvent[])
        setLoading(false)
      })
  }, [profile?.id])

  async function reactivate(eventId: string) {
    if (!window.confirm(`Reactivate ${eventId} to upcoming?`)) return
    setError(null)
    setBusy(eventId)
    const { error: e } = await supabase.from('events').update({ status: 'upcoming' }).eq('event_id', eventId)
    setBusy(null)
    if (e) {
      setError(e.message)
      return
    }
    setEvents((prev) => prev.filter((ev) => ev.event_id !== eventId))
  }

  async function exportCsv(eventId: string) {
    setBusy(`csv-${eventId}`)
    setError(null)
    try {
      const rows = await fetchEventRows(eventId)
      const header = ['Date', 'Timestamp', 'Name', 'Section', 'Session', 'Status']
      const csv = [
        header.join(','),
        ...rows.map((row) =>
          [row.attendance_date ?? '', row.scan_time ?? '', row.student_name, row.section, row.session_type, row.status]
            .map((value) => `"${String(value).replace(/"/g, '""')}"`)
            .join(',')
        ),
      ].join('\n')
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `attendance-${eventId}.csv`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  async function exportPdf(eventId: string, eventName: string) {
    setBusy(`pdf-${eventId}`)
    setError(null)
    try {
      const rows = await fetchEventRows(eventId)
      const win = window.open('', '_blank')
      if (!win) throw new Error('Allow pop-ups to open the printable report.')
      const body = rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.attendance_date ?? '')}</td><td>${escapeHtml(row.scan_time ?? '')}</td>` +
            `<td>${escapeHtml(row.student_name)}</td><td>${escapeHtml(row.section)}</td>` +
            `<td>${escapeHtml(row.session_type)}</td><td>${escapeHtml(row.status)}</td></tr>`
        )
        .join('')
      win.document.write(`<!doctype html><html><head><title>${escapeHtml(eventName)}</title>
        <style>body{font-family:system-ui,sans-serif;padding:24px;color:#1a1520}h1{color:#800020}
        table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #d8cac0;padding:6px;text-align:left}
        th{background:#800020;color:#ffd700}</style></head><body>
        <h1>DIGITS Attendance — ${escapeHtml(eventName)}</h1>
        <table><thead><tr><th>Date</th><th>Timestamp</th><th>Name</th><th>Section</th><th>Session</th><th>Status</th></tr></thead>
        <tbody>${body || '<tr><td colspan="6">No attendance rows.</td></tr>'}</tbody></table>
        <script>window.onload=function(){window.print()}</script></body></html>`)
      win.document.close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">History</div>
          <h1>🗄️ Archive</h1>
          <p className="welcome-sub">Completed &amp; cancelled events — kept out of main dashboards, still exportable</p>
        </div>
        <div className="header-actions">
          <Link to="/" className="btn btn-ghost">← Dashboard</Link>
          <Link to="/officer" className="btn btn-ghost">Officer Hub</Link>
        </div>
      </section>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      <section className="events-section">
        <div className="section-header">
          <h2>Completed / Cancelled</h2>
          <span className="badge badge-muted">{events.length} total</span>
        </div>
        {loading ? (
          <p className="small muted">Loading…</p>
        ) : events.length > 0 ? (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Date</th>
                  <th>Venue</th>
                  <th>Status</th>
                  <th>AM / PM</th>
                  <th style={{ minWidth: 160 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.event_id}>
                    <td>
                      <strong style={{ color: 'var(--maroon)' }}>{e.event_name}</strong>
                      <br />
                      <span className="small muted" style={{ fontFamily: 'monospace' }}>{e.event_id}</span>
                    </td>
                    <td className="small">{e.event_date}</td>
                    <td className="small muted">{e.venue || 'TBA'}</td>
                    <td><span className={`status-badge status-${e.status}`}>{e.status}</span></td>
                    <td>
                      {!!e.has_am_session && <span className="session-pill am">AM</span>}
                      {!!e.has_pm_session && <span className="session-pill pm">PM</span>}
                      {!e.has_am_session && !e.has_pm_session && <span className="small muted">—</span>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={busy === `csv-${e.event_id}`}
                          onClick={() => void exportCsv(e.event_id)}
                        >
                          Excel
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={busy === `pdf-${e.event_id}`}
                          onClick={() => void exportPdf(e.event_id, e.event_name)}
                        >
                          PDF
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={busy === e.event_id}
                            onClick={() => void reactivate(e.event_id)}
                          >
                            ↩ Reactivate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon">🗄️</div>
            <p>
              <strong>No archived events</strong>
              <br />
              When you mark an event <code>completed</code> or <code>cancelled</code> it moves here — still exportable via Excel/PDF.
            </p>
            <Link to="/officer" className="btn btn-sm btn-primary">Create / Manage Events</Link>
          </div>
        )}
      </section>

      <section className="events-section" style={{ background: 'var(--gold-soft)', borderColor: 'var(--gold-border)' }}>
        <h3 style={{ color: 'var(--maroon)', fontSize: 14, fontWeight: 800, marginBottom: 6 }}>How status works</h3>
        <p className="small muted" style={{ margin: 0, lineHeight: 1.6 }}>
          Dashboards show only <span className="status-badge status-upcoming">upcoming</span> +{' '}
          <span className="status-badge status-active">active</span> sorted by <code>event_date</code> — so newly created
          events appear instantly for everyone. Mark <code>completed</code>/<code>cancelled</code> to archive (hides from
          dashboards). Analytics &amp; reports keep date windows for trends.
        </p>
      </section>
    </div>
  )
}
