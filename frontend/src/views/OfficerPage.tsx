import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { invalidateStudentEvents } from '../lib/studentEvents'
import { saveEventStatus } from '../lib/eventStatus'
import { manilaDate } from '../lib/attendanceDate'
import { CalendarDays, CircleCheck, Users, ChartNoAxesCombined, Lock, ScanLine, Megaphone, Settings, ShieldCheck } from 'lucide-react'
import {
  canAccessAdminPanel,
  canCreateEvents,
  type AttendanceEvent,
  type AttendanceRecord,
} from '../lib/types'

const DEFAULT_TIMES = {
  am_timein_start: '08:00',
  am_timein_cutoff: '09:00',
  am_timeout_start: '11:30',
  am_timeout_cutoff: '12:30',
  pm_timein_start: '13:00',
  pm_timein_cutoff: '14:00',
  pm_timeout_start: '16:30',
  pm_timeout_cutoff: '17:30',
}

interface EventForm {
  event_name: string
  description: string
  event_date: string
  venue: string
  has_am_session: boolean
  am_timein_start: string
  am_timein_cutoff: string
  am_timeout_start: string
  am_timeout_cutoff: string
  has_pm_session: boolean
  pm_timein_start: string
  pm_timein_cutoff: string
  pm_timeout_start: string
  pm_timeout_cutoff: string
}

const BLANK_FORM: EventForm = {
  event_name: '',
  description: '',
  event_date: '',
  venue: '',
  has_am_session: true,
  ...DEFAULT_TIMES,
  has_pm_session: false,
}

interface SavedReport {
  id: number
  filename: string
  event_id: string | null
  created_at: string | null
}

/** Port of `templates/officer_dashboard.html`. */
export default function OfficerPage() {
  const { profile, roles } = useAuth()
  const [events, setEvents] = useState<AttendanceEvent[] | null>(null)
  const [todayAttendance, setTodayAttendance] = useState(0)
  const [savedReports, setSavedReports] = useState<SavedReport[]>([])
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<EventForm>({ ...BLANK_FORM })
  const [saving, setSaving] = useState(false)
  const [reportEvent, setReportEvent] = useState('')
  const [exporting, setExporting] = useState(false)

  const fullAccess = canAccessAdminPanel(profile, roles)
  const canCreate = canCreateEvents(profile, roles)

async function downloadReport(report: SavedReport) {
    const { data, error } = await supabase
      .from('report_exports')
      .select('filename, mime_type, content')
      .eq('id', report.id)
      .maybeSingle()
    if (error || !data) {
      setFlash({ kind: 'err', text: error?.message ?? 'Report not found' })
      return
    }
    const raw = data.content as unknown as string | null
    if (!raw) {
      setFlash({ kind: 'err', text: 'This report has no stored content.' })
      return
    }
    // PostgREST returns bytea as `\x…` hex; fall back to base64 for older rows.
    let bytes: Uint8Array
    if (raw.startsWith('\\x')) {
      const hex = raw.slice(2)
      bytes = new Uint8Array(hex.length / 2)
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    } else {
      const bin = atob(raw)
      bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    }
    const url = URL.createObjectURL(
      new Blob([bytes.buffer as ArrayBuffer], { type: data.mime_type || 'application/octet-stream' })
    )
    const a = document.createElement('a')
    a.href = url
    a.download = data.filename || `report-${report.id}`
    a.click()
    URL.revokeObjectURL(url)
    setFlash({ kind: 'ok', text: `${data.filename} downloaded.` })
  }

  async function load() {
    const [eventsRes, todayRes, reportsRes] = await Promise.all([
      supabase.from('events').select('*').order('event_date', { ascending: false }).limit(100),
      supabase
        .from('attendance')
        .select('id', { count: 'exact', head: true })
        .eq('attendance_date', manilaDate()),
      supabase.from('report_exports').select('*').order('created_at', { ascending: false }).limit(10),
    ])
    if (eventsRes.error) setFlash({ kind: 'err', text: eventsRes.error.message })
    else setEvents((eventsRes.data ?? []) as AttendanceEvent[])
    setTodayAttendance(todayRes.count ?? 0)
    setSavedReports((reportsRes.data ?? []) as SavedReport[])
  }

  useEffect(() => {
    void load()
  }, [])

  async function flashMsg(kind: 'ok' | 'err', text: string) {
    setFlash({ kind, text })
    await new Promise((resolve) => setTimeout(resolve, 2600))
    setFlash((current) => (current?.text === text ? null : current))
  }

  function setField<K extends keyof EventForm>(key: K, value: EventForm[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function openEventForm() {
    if (!form.event_date) setField('event_date', manilaDate())
    setModalOpen(true)
  }

  async function createEvent(event: React.FormEvent) {
    event.preventDefault()
    if (!form.event_name.trim()) {
      await flashMsg('err', 'Event name is required.')
      return
    }
    setSaving(true)
    const { error } = await supabase.rpc('create_event', {
      p_event_name: form.event_name.trim(),
      p_description: form.description.trim(),
      p_event_date: form.event_date,
      p_venue: form.venue.trim(),
      p_has_am: form.has_am_session,
      p_am_timein_start: form.am_timein_start || '08:00',
      p_am_timein_cutoff: form.am_timein_cutoff || '09:00',
      p_am_timeout_start: form.am_timeout_start || '11:30',
      p_am_timeout_cutoff: form.am_timeout_cutoff || '12:30',
      p_has_pm: form.has_pm_session,
      p_pm_timein_start: form.pm_timein_start || '13:00',
      p_pm_timein_cutoff: form.pm_timein_cutoff || '14:00',
      p_pm_timeout_start: form.pm_timeout_start || '16:30',
      p_pm_timeout_cutoff: form.pm_timeout_cutoff || '17:30',
    })
    setSaving(false)
    if (error) {
      await flashMsg('err', error.message)
      return
    }
    invalidateStudentEvents()
    setForm({ ...BLANK_FORM })
    setModalOpen(false)
    await flashMsg('ok', 'Event created.')
    await load()
  }

  async function updateStatus(eventId: string, status: 'completed' | 'cancelled') {
    if (!window.confirm(`Mark ${eventId} as ${status}?`)) return
    const error = await saveEventStatus(eventId, status)
    if (error) await flashMsg('err', error)
    else {
      await flashMsg('ok', `Server confirmed: ${eventId} is ${status}.`)
      await load()
    }
  }

  async function fetchRows(eventId?: string) {
    let query = supabase
      .from('attendance')
      .select('*')
      .order('student_name', { ascending: true })
      .limit(5000)
    if (eventId) query = query.eq('event_id', eventId)
    const [{ data, error }, eventsRes] = await Promise.all([query, supabase.from('events').select('event_id,event_name')])
    if (error) throw new Error(error.message)
    const names = new Map(
      ((eventsRes.data ?? []) as { event_id: string; event_name: string }[]).map((row) => [row.event_id, row.event_name])
    )
    return ((data ?? []) as AttendanceRecord[]).map((row) => ({
      ...row,
      event_name: names.get(row.event_id) ?? row.event_id,
    }))
  }

  async function exportCsv(eventId?: string) {
    setExporting(true)
    try {
      const rows = await fetchRows(eventId)
      const header = ['Date', 'Timestamp', 'Name', 'Section', 'Event', 'Session', 'Status']
      const csv = [
        header.join(','),
        ...rows.map((row) =>
          [
            row.attendance_date ?? '',
            row.scan_time ?? '',
            row.student_name,
            row.section,
            row.event_name,
            row.session_type,
            row.status,
          ]
            .map((value) => `"${String(value).replace(/"/g, '""')}"`)
            .join(',')
        ),
      ].join('\n')
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      downloadBlob(blob, `attendance-${eventId || 'all'}-${new Date().toISOString().slice(0, 10)}.csv`)
      await flashMsg('ok', `Exported ${rows.length} attendance row(s).`)
    } catch (error) {
      await flashMsg('err', error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }

  async function exportPdf(eventId?: string) {
    setExporting(true)
    try {
      const rows = await fetchRows(eventId)
      const win = window.open('', '_blank')
      if (!win) throw new Error('Allow pop-ups to open the printable report.')
      const body = rows
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.attendance_date ?? '')}</td><td>${escapeHtml(row.scan_time ?? '')}</td>` +
            `<td>${escapeHtml(row.student_name)}</td><td>${escapeHtml(row.section)}</td>` +
            `<td>${escapeHtml(row.event_name)}</td><td>${escapeHtml(row.session_type)}</td>` +
            `<td>${escapeHtml(row.status)}</td></tr>`
        )
        .join('')
      win.document.write(`<!doctype html><html><head><title>Attendance report</title>
        <style>body{font-family:system-ui,sans-serif;padding:24px;color:#1a1520}h1{color:#800020}
        table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #d8cac0;padding:6px;text-align:left}
        th{background:#800020;color:#ffd700}</style></head><body>
        <h1>DIGITS Attendance Report ${eventId ? `— ${escapeHtml(eventId)}` : ''}</h1>
        <table><thead><tr><th>Date</th><th>Timestamp</th><th>Name</th><th>Section</th><th>Event</th><th>Session</th><th>Status</th></tr></thead>
        <tbody>${body || '<tr><td colspan="7">No attendance rows.</td></tr>'}</tbody></table>
        <script>window.onload=function(){window.print()}</script></body></html>`)
      win.document.close()
    } catch (error) {
      await flashMsg('err', error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }

  const sortedEvents = useMemo(() => events ?? [], [events])

  return (
    <div className="officer-dashboard">
      <section className="dashboard-header">
        <div>
          <h1>Officer dashboard</h1>
          <p className="welcome-sub">
            <span>{profile?.student_id ?? '—'}</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span>{profile?.section ?? '—'}</span>
          </p>
        </div>
        <div className="header-actions">
          {canCreate && (
            <button type="button" className="btn btn-primary btn-create-event" onClick={openEventForm}>
              ＋ Create Event
            </button>
          )}
          <Link to="/scan" className="btn btn-ghost"><ScanLine /> Scan QR</Link>
        </div>
      </section>

      {flash && (
        <div className={`flash-message ${flash.kind === 'ok' ? 'flash-success' : 'flash-danger'}`} role="status">
          {flash.text}
        </div>
      )}

      <section className="stats-grid" aria-label="Officer statistics">
        <div className="stat-card">
          <div className="stat-icon"><CalendarDays /></div>
          <div className="stat-info">
            <span className="stat-value">{sortedEvents.length}</span>
            <span className="stat-label">Upcoming Events</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><CircleCheck /></div>
          <div className="stat-info">
            <span className="stat-value">{todayAttendance}</span>
            <span className="stat-label">Today's Attendance</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><Users /></div>
          <div className="stat-info">
            <span className="stat-value">{roles.length}</span>
            <span className="stat-label">My Roles</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">{fullAccess ? <ChartNoAxesCombined /> : <Lock />}</div>
          <div className="stat-info">
            <span className="stat-value" style={{ fontSize: fullAccess ? undefined : 16 }}>
              {fullAccess ? sortedEvents.filter((event) => event.status === 'active').length : 'Limited'}
            </span>
            <span className="stat-label">{fullAccess ? 'Active Events' : 'Access Level'}</span>
          </div>
        </div>
      </section>

      <section className="quick-actions" aria-label="Officer quick actions">
        <div className="section-header">
          <h2 className="section-title">Quick actions</h2>
          <span className="small muted">Officer tools</span>
        </div>
        <div className="action-grid">
          <Link to="/scan" className="action-card">
            <span className="action-icon"><ScanLine /></span>
            <span className="action-label">Scan QR</span>
            <span className="small muted">AM / PM sessions</span>
          </Link>
          {fullAccess && (
            <>
              <Link to="/announcements" className="action-card">
                <span className="action-icon"><Megaphone /></span>
                <span className="action-label">Announcements</span>
                <span className="small muted">Notify students</span>
              </Link>
              <Link to="/analytics" className="action-card">
                <span className="action-icon"><ChartNoAxesCombined /></span>
                <span className="action-label">Analytics</span>
                <span className="small muted">Trends &amp; reports</span>
              </Link>
            </>
          )}
          {fullAccess && (
            <Link to="/admin" className="action-card">
              <span className="action-icon"><ShieldCheck /></span>
              <span className="action-label">Admin Panel</span>
              <span className="small muted">Users &amp; verification</span>
            </Link>
          )}
          <Link to="/settings" className="action-card">
            <span className="action-icon"><Settings /></span>
            <span className="action-label">Settings</span>
            <span className="small muted">Profile &amp; password</span>
          </Link>
        </div>
      </section>

      <section className="events-section" aria-label="Upcoming events">
        <div className="section-header">
          <h2>Upcoming events</h2>
          {sortedEvents.length > 0 && <span className="badge badge-muted">{sortedEvents.length} total</span>}
        </div>
        {!events ? (
          <span className="spinner" />
        ) : sortedEvents.length ? (
          <div className="events-list">
            {sortedEvents.map((event) => (
              <div className="event-card" key={event.id}>
                <div className="event-info">
                  <h3 title={event.event_name}>{event.event_name}</h3>
                  <p>
                    <span>📅 {event.event_date}</span>
                    <span style={{ opacity: 0.35 }}>•</span>
                    <span>📍 {event.venue || 'TBA'}</span>
                  </p>
                  <div className="event-meta">
                    <span className={`status-badge status-${(event.status ?? 'upcoming').toLowerCase()}`}>
                      {event.status ?? 'upcoming'}
                    </span>
                    {event.has_am_session === 1 && <span className="session-pill am">🌅 AM</span>}
                    {event.has_pm_session === 1 && <span className="session-pill pm">🌇 PM</span>}
                    <span className="small muted" style={{ marginLeft: 2 }}>{event.event_id}</span>
                  </div>
                </div>
                <div className="event-actions">
                  <Link to={`/events/${event.event_id}`} className="btn btn-sm btn-ghost">View</Link>
                  {fullAccess && (
                    <>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => void updateStatus(event.event_id, 'completed')}>
                        ✓ Complete
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => void updateStatus(event.event_id, 'cancelled')}>
                        ✕ Cancel
                      </button>
                      <Link to={`/events/${event.event_id}`} className="btn btn-sm btn-primary">Manage</Link>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon">🗓️</div>
            <p>
              <strong>No upcoming events</strong>
              <br />
              Create your first event to start taking attendance.
            </p>
            {canCreate ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={openEventForm}>
                ＋ Create Event
              </button>
            ) : (
              <span className="small muted">Ask a full-access officer to create one.</span>
            )}
          </div>
        )}
      </section>

      <section className="events-section" aria-label="Reports and sync">
        <div className="section-header">
          <h2>Reports &amp; cloud sync</h2>
          <span className="small muted">Excel (surname A-Z) • PDF • Sheets</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn btn-sm btn-primary" disabled={exporting} onClick={() => void exportCsv()}>
            ⬇ Excel (All)
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting} onClick={() => void exportPdf()}>
            ⬇ PDF (All)
          </button>
          <Link to="/analytics" className="btn btn-sm btn-ghost">📈 Analytics &amp; ML</Link>
        </div>
        <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            id="reportEventSelect"
            value={reportEvent}
            onChange={(event) => setReportEvent(event.target.value)}
            style={{ padding: '8px 12px', border: '1.5px solid var(--border-2)', borderRadius: 999, fontSize: 13, minWidth: 220 }}
          >
            <option value="">— Select event for filtered export —</option>
            {sortedEvents.map((event) => (
              <option key={event.event_id} value={event.event_id}>
                {event.event_name} — {event.event_date}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting} onClick={() => void exportCsv(reportEvent || undefined)}>
            Export Event Excel
          </button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={exporting} onClick={() => void exportPdf(reportEvent || undefined)}>
            Export Event PDF
          </button>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          Excel: <strong>Date, Timestamp, Name, Section</strong> + Event/Session/Status — surname A-Z.
        </p>
        <div id="savedReports" style={{ marginTop: 14, overflowX: 'auto' }}>
          <table className="admin-table" style={{ width: '100%', minWidth: 520 }}>
            <thead>
              <tr><th>Saved report</th><th>Event</th><th>Created</th><th /></tr>
            </thead>
            <tbody>
              {savedReports.length ? (
                savedReports.map((report) => (
                  <tr key={report.id}>
                    <td>{report.filename}</td>
                    <td>{report.event_id || 'All events'}</td>
                    <td>{report.created_at}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => void downloadReport(report)}
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={4} className="small muted">No saved reports yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="access-info" aria-label="Access level">
        <div className="info-card">
          <h3>📋 Your Access Level</h3>
          {fullAccess ? (
            <p className="access-full">✅ Full Access — create events, announcements, view all data.</p>
          ) : (
            <p className="access-limited">📌 Limited Access — scan QR for your section/year only.</p>
          )}
          <p className="access-detail">Roles: {roles.length ? roles.join(', ') : 'None'}</p>
        </div>
      </section>

      {modalOpen && (
        <div
          className="modal open"
          role="dialog"
          aria-modal="true"
          aria-labelledby="createEventTitle"
          style={{ display: 'grid' }}
          onClick={(event) => event.target === event.currentTarget && setModalOpen(false)}
        >
          <div className="modal-content modal-large">
            <div className="modal-head">
              <h2 id="createEventTitle">Create event</h2>
              <button type="button" className="close" aria-label="Close" onClick={() => setModalOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              <form onSubmit={createEvent}>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="eventName">Event Name *</label>
                    <input
                      type="text"
                      id="eventName"
                      placeholder="e.g., General Assembly"
                      value={form.event_name}
                      onChange={(event) => setField('event_name', event.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="eventDate">Event Date (PHT) *</label>
                    <input
                      type="date"
                      id="eventDate"
                      value={form.event_date}
                      onChange={(event) => setField('event_date', event.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="eventVenue">Venue</label>
                  <input
                    type="text"
                    id="eventVenue"
                    placeholder="e.g., Room 301"
                    value={form.venue}
                    onChange={(event) => setField('venue', event.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="eventDescription">Description</label>
                  <textarea
                    id="eventDescription"
                    rows={2}
                    value={form.description}
                    onChange={(event) => setField('description', event.target.value)}
                  />
                </div>
                <div className="form-row">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={form.has_am_session}
                      onChange={(event) => setField('has_am_session', event.target.checked)}
                    />{' '}
                    AM session
                  </label>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={form.has_pm_session}
                      onChange={(event) => setField('has_pm_session', event.target.checked)}
                    />{' '}
                    PM session
                  </label>
                </div>
                {(form.has_am_session || form.has_pm_session) && (
                  <div className="form-row">
                    {form.has_am_session && (
                      <div>
                        <h4>AM</h4>
                        {(
                          [
                            ['am_timein_start', 'Time-in starts'],
                            ['am_timein_cutoff', 'Time-in cutoff'],
                            ['am_timeout_start', 'Time-out starts'],
                            ['am_timeout_cutoff', 'Time-out cutoff'],
                          ] as const
                        ).map(([key, label]) => (
                          <div className="form-group" key={key}>
                            <label htmlFor={`event-${key}`}>{label}</label>
                            <input
                              id={`event-${key}`}
                              type="time"
                              value={form[key]}
                              onChange={(event) => setField(key, event.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    {form.has_pm_session && (
                      <div>
                        <h4>PM</h4>
                        {(
                          [
                            ['pm_timein_start', 'Time-in starts'],
                            ['pm_timein_cutoff', 'Time-in cutoff'],
                            ['pm_timeout_start', 'Time-out starts'],
                            ['pm_timeout_cutoff', 'Time-out cutoff'],
                          ] as const
                        ).map(([key, label]) => (
                          <div className="form-group" key={key}>
                            <label htmlFor={`event-${key}`}>{label}</label>
                            <input
                              id={`event-${key}`}
                              type="time"
                              value={form[key]}
                              onChange={(event) => setField(key, event.target.value)}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)}>Cancel</button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Creating…' : 'Create Event'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function escapeHtml(value: string) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}
