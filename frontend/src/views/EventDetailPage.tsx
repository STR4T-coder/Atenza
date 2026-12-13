import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { invalidateStudentEvents } from '../lib/studentEvents'
import { saveEventStatus } from '../lib/eventStatus'
import { manilaTimestamp } from '../lib/attendanceDate'
import type { AttendanceEvent, AttendanceRecord, AttendanceSummary } from '../lib/types'
import { canCreateEvents } from '../lib/types'

interface StudentInfo {
  student_id: string
  last_name: string
  first_name: string
  section: string
}

const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM in',
  am_out: 'AM out',
  pm_in: 'PM in',
  pm_out: 'PM out',
}

const STATUS_OPTIONS = ['upcoming', 'active', 'completed', 'cancelled']

function summaryBadgeClass(overall: string | null, eventStatus: string | null | undefined) {
  const sc = (overall ?? '').toLowerCase()
  if (sc === 'present') return 'status-active'
  if (sc === 'late' || sc === 'incomplete') return 'status-completed'
  if (sc === 'absent') return `status-${eventStatus ?? 'upcoming'}`
  return 'status-upcoming'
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

export default function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>()
  const { profile, roles } = useAuth()
  const navigate = useNavigate()
  const canEditStatus = canCreateEvents(profile, roles)
  const [event, setEvent] = useState<AttendanceEvent | null>(null)
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const [summaries, setSummaries] = useState<AttendanceSummary[] | null>(null)
  const [users, setUsers] = useState<StudentInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [savingStatus, setSavingStatus] = useState(false)
  const [confirmedStatus, setConfirmedStatus] = useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!eventId) return
    supabase
      .from('events')
      .select('*')
      .eq('event_id', eventId)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (e) setError(e.message)
        else setEvent(data)
      })

    supabase
      .from('attendance')
      .select('*')
      .eq('event_id', eventId)
      .order('scan_time', { ascending: true })
      .then(({ data, error: e }) => {
        if (e) setError(e.message)
        else setRecords(data ?? [])
      })

    supabase
      .from('attendance_summary')
      .select('*')
      .eq('event_id', eventId)
      .then(async ({ data, error: e }) => {
        if (e) {
          setError(e.message)
          return
        }
        setSummaries(data ?? [])
        const ids = (data ?? []).map((s) => s.student_id)
        if (ids.length > 0) {
          const { data: us } = await supabase
            .from('users')
            .select('student_id, last_name, first_name, section')
            .in('student_id', ids)
          setUsers(us ?? [])
        }
      })
  }, [eventId])

  const userByStudentId = useMemo(() => {
    const map = new Map<string, StudentInfo>()
    for (const u of users) map.set(u.student_id, u)
    return map
  }, [users])

  const nameOf = (studentId: string) => {
    const u = userByStudentId.get(studentId)
    return u ? `${u.last_name}, ${u.first_name}` : 'unknown'
  }

  function exportCsv() {
    if (!summaries) return
    const rows = [
      ['Student ID', 'Name', 'Section', 'AM', 'AM in', 'AM out', 'PM', 'PM in', 'PM out', 'Overall'],
      ...summaries.map((s) => [
        s.student_id,
        nameOf(s.student_id),
        userByStudentId.get(s.student_id)?.section ?? '',
        s.am_status ?? '',
        s.am_time_in ?? '',
        s.am_time_out ?? '',
        s.pm_status ?? '',
        s.pm_time_in ?? '',
        s.pm_time_out ?? '',
        s.overall_status ?? '',
      ]),
    ]
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${eventId}_attendance.csv`)
  }

  function exportPdf() {
    if (!summaries) return
    const win = window.open('', '_blank')
    if (!win) {
      setError('Allow pop-ups to open the printable report.')
      return
    }
    const body = summaries
      .map(
        (s) =>
          `<tr><td>${escapeHtml(s.student_id)}</td><td>${escapeHtml(nameOf(s.student_id))}</td>` +
          `<td>${escapeHtml(userByStudentId.get(s.student_id)?.section ?? '')}</td>` +
          `<td>${escapeHtml(s.am_status ?? '')}</td><td>${escapeHtml(s.pm_status ?? '')}</td>` +
          `<td>${escapeHtml(s.overall_status ?? '')}</td></tr>`
      )
      .join('')
    win.document.write(`<!doctype html><html><head><title>${escapeHtml(event?.event_name ?? eventId ?? '')}</title>
      <style>body{font-family:system-ui,sans-serif;padding:24px;color:#1a1520}h1{color:#800020}
      table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #d8cac0;padding:6px;text-align:left}
      th{background:#800020;color:#ffd700}</style></head><body>
      <h1>DIGITS Attendance — ${escapeHtml(event?.event_name ?? '')}</h1>
      <p>${escapeHtml(eventId ?? '')} • ${escapeHtml(event?.event_date ?? '')}</p>
      <table><thead><tr><th>Student ID</th><th>Name</th><th>Section</th><th>AM</th><th>PM</th><th>Overall</th></tr></thead>
      <tbody>${body || '<tr><td colspan="6">No attendance rows.</td></tr>'}</tbody></table>
      <script>window.onload=function(){window.print()}</script></body></html>`)
    win.document.close()
  }

  async function setStatus(status: string) {
    if (!eventId || savingStatus) return
    setSavingStatus(true)
    setConfirmedStatus('')
    setError(null)
    const problem = await saveEventStatus(eventId, status)
    setSavingStatus(false)
    if (problem) return setError(problem)
    setEvent(prev => prev?.event_id === eventId ? { ...prev, status } : prev)
    setConfirmedStatus(`Server confirmed: ${eventId} is ${status}.`)
  }

  async function deleteEvent() {
    if (!eventId) return
    if (!window.confirm(`Permanently delete "${event?.event_name ?? eventId}" and ALL its attendance records?\n\nThis cannot be undone.`)) return
    setDeleting(true)
    setError(null)
    const { error: e } = await supabase.rpc('delete_event', { p_event_id: eventId })
    setDeleting(false)
    if (e) setError(e.message)
    else {
      invalidateStudentEvents()
      navigate('/archive')
    }
  }

  if (error && !event) return <div className="flash-message flash-danger" role="alert">{error}</div>
  if (!event) return <p className="small muted">Loading…</p>

  return (
    <div className="officer-dashboard">
      {error && <div className="flash-message flash-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      <section className="dashboard-header">
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="kicker">Event Detail</div>
          <h1>{event.event_name}</h1>
          <p className="welcome-text">
            <span>📅 {event.event_date}</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span>📍 {event.venue || 'TBA'}</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span className={`status-badge status-${event.status ?? 'upcoming'}`}>{event.status ?? 'upcoming'}</span>
          </p>
          <div className="event-meta" style={{ marginTop: 8 }}>
            {!!event.has_am_session && <span className="session-pill am">🌅 AM</span>}
            {!!event.has_pm_session && <span className="session-pill pm">🌇 PM</span>}
            <span className="small muted" style={{ marginLeft: 6 }}>{event.event_id}</span>
          </div>
        </div>
        <div className="header-actions">
          <Link to="/events" className="btn btn-ghost">← Back</Link>
          <button type="button" className="btn btn-primary" onClick={exportCsv} disabled={!summaries?.length}>
            ⬇ Excel
          </button>
          <button type="button" className="btn btn-ghost" onClick={exportPdf} disabled={!summaries?.length}>
            ⬇ PDF
          </button>
          {canEditStatus && (
            <button type="button" className="btn btn-danger" onClick={() => void deleteEvent()} disabled={deleting}>
              {deleting ? 'Deleting…' : '🗑 Delete Event'}
            </button>
          )}
        </div>
      </section>

      {canEditStatus && (
        <section className="quick-actions" aria-label="Event status">
          <div className="section-header">
            <h2 className="section-title">Event status</h2>
          </div>
          <div className="form-row" style={{ maxWidth: 320 }}>
            <label htmlFor="event-status">Status</label>
            <select
              id="event-status"
              value={event.status ?? 'upcoming'}
              disabled={savingStatus}
              onChange={(e) => void setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <p role="status">{savingStatus ? 'Saving event status…' : confirmedStatus}</p>
        </section>
      )}

      {event.description && (
        <section className="quick-actions" aria-label="Event description">
          <div className="section-header">
            <h2 className="section-title">Description</h2>
          </div>
          <p className="muted" style={{ lineHeight: 1.6 }}>{event.description}</p>
        </section>
      )}

      <section className="events-section" aria-label="Session windows">
        <div className="section-header">
          <h2>Session windows</h2>
        </div>
        <div className="events-list">
          {!!event.has_am_session && (
            <div className="event-card">
              <div className="event-info">
                <h3>🌅 AM Session</h3>
                <p>
                  <span>In: <strong>{event.am_timein_start || '—'}</strong> → cutoff <strong>{event.am_timein_cutoff || '—'}</strong></span>
                </p>
                <p>
                  <span>Out: <strong>{event.am_timeout_start || '—'}</strong> → cutoff <strong>{event.am_timeout_cutoff || '—'}</strong></span>
                </p>
              </div>
            </div>
          )}
          {!!event.has_pm_session && (
            <div className="event-card">
              <div className="event-info">
                <h3>🌇 PM Session</h3>
                <p>
                  <span>In: <strong>{event.pm_timein_start || '—'}</strong> → cutoff <strong>{event.pm_timein_cutoff || '—'}</strong></span>
                </p>
                <p>
                  <span>Out: <strong>{event.pm_timeout_start || '—'}</strong> → cutoff <strong>{event.pm_timeout_cutoff || '—'}</strong></span>
                </p>
              </div>
            </div>
          )}
          {!event.has_am_session && !event.has_pm_session && (
            <div className="empty-state">
              <div className="empty-state-icon">⏱️</div>
              <p><strong>No sessions configured</strong><br />This event has no AM/PM windows.</p>
            </div>
          )}
        </div>
      </section>

      <section className="events-section" aria-label="Attendance summary">
        <div className="section-header">
          <h2>Attendance summary</h2>
          <span className="badge badge-muted">{summaries?.length ?? 0} students</span>
        </div>
        {summaries === null ? (
          <p className="small muted">Loading…</p>
        ) : summaries.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">📊</div>
            <p><strong>No recorded scans yet</strong><br />Scans will appear here after officers use the QR scanner.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%', minWidth: 640 }}>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Section</th>
                  <th>AM</th>
                  <th>AM in</th>
                  <th>AM out</th>
                  <th>PM</th>
                  <th>PM in</th>
                  <th>PM out</th>
                  <th>Overall</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={s.id}>
                    <td>{s.student_id} — {nameOf(s.student_id)}</td>
                    <td>{userByStudentId.get(s.student_id)?.section || '-'}</td>
                    <td>{s.am_status || '-'}</td>
                    <td>{manilaTimestamp(s.am_time_in)}</td>
                    <td>{manilaTimestamp(s.am_time_out)}</td>
                    <td>{s.pm_status || '-'}</td>
                    <td>{manilaTimestamp(s.pm_time_in)}</td>
                    <td>{manilaTimestamp(s.pm_time_out)}</td>
                    <td>
                      <span className={`status-badge ${summaryBadgeClass(s.overall_status, event.status)}`}>
                        {s.overall_status || '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="events-section" aria-label="Raw scans">
        <div className="section-header">
          <h2>Raw scans</h2>
          <span className="badge badge-muted">{records?.length ?? 0} scans</span>
        </div>
        {records === null ? (
          <p className="small muted">Loading…</p>
        ) : records.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">📭</div>
            <p><strong>No scans</strong><br />This event has no attendance records yet.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%', minWidth: 520 }}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Student</th>
                  <th>Section</th>
                  <th>Session</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{manilaTimestamp(r.scan_time)}</td>
                    <td>{r.student_name}</td>
                    <td>{r.section || '-'}</td>
                    <td>{SESSION_LABELS[r.session_type] ?? r.session_type}</td>
                    <td>{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
