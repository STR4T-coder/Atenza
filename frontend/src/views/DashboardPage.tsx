import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import Modal from '../components/Modal'
import { supabase } from '../lib/supabase'
import { studentEvents, type StudentEvent } from '../lib/studentEvents'
import { Archive, CalendarDays, ChartNoAxesCombined, CircleCheck, CircleDashed, CircleX, Clock3, History, Megaphone, QrCode, ScanLine, Settings, ShieldCheck, UserRoundCog } from 'lucide-react'
import { manilaDate, manilaTimestamp } from '../lib/attendanceDate'
import {
  canAccessAdminPanel,
  canCreateEvents,
  FINANCE_ROLES,
  canUseOfficerTools,
  type AttendanceRecord,
  type AttendanceSummary,
  type Notification,
} from '../lib/types'

interface Stats {
  total: number
  present: number
  late: number
  incomplete: number
  absent: number
}

const EMPTY_STATS: Stats = { total: 0, present: 0, late: 0, incomplete: 0, absent: 0 }

/** Port of `templates/dashboard.html`. */
export default function DashboardPage() {
  const { profile, roles } = useAuth()
  const navigate = useNavigate()

  const [events, setEvents] = useState<StudentEvent[]>([])
  const [stats, setStats] = useState<Stats>(EMPTY_STATS)
  const [recent, setRecent] = useState<AttendanceRecord[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState({ events: false, summary: false, recent: false })
  const [attempt, setAttempt] = useState(0)
  const [popupOpen, setPopupOpen] = useState(false)
  const [dontShowAgain, setDontShowAgain] = useState(true)
  const popupKey = profile ? `atenza:events-hidden:${profile.org_id}:${profile.id}` : null

  const canScan = canUseOfficerTools(profile, roles)
  const isAdminAccess = canAccessAdminPanel(profile, roles)
  const canCreate = canCreateEvents(profile, roles)

  const upcoming = useMemo(() => {
    const today = manilaDate()
    return events
      .filter((event) => {
        const status = (event.status ?? 'upcoming').toLowerCase()
        if (status === 'completed' || status === 'cancelled') return false
        return event.event_date >= today || status === 'active'
      })
      .slice(0, 8)
  }, [events])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      const [eventsRes, summaryRes, recentRes] = await Promise.all([
        profile ? studentEvents(profile) : { data: [], count: 0, error: null },
        profile
          ? supabase.from('attendance_summary').select('overall_status').eq('org_id', profile.org_id).eq('student_id', profile.student_id)
          : Promise.resolve({ data: [], error: null }),
        profile
          ? supabase
              .from('attendance')
              .select('id,event_id,student_name,session_type,scan_time,status')
              .eq('org_id', profile.org_id)
              .eq('student_id', profile.student_id)
              .order('scan_time', { ascending: false })
              .limit(10)
          : Promise.resolve({ data: [], error: null }),
      ])
      if (!active) return
      setFailed({ events: !!eventsRes.error, summary: !!summaryRes.error, recent: !!recentRes.error })
      setEvents([...(eventsRes.data ?? [])].reverse())

      const summaries = (summaryRes.data ?? []) as AttendanceSummary[]
      const next: Stats = { ...EMPTY_STATS, total: eventsRes.count ?? eventsRes.data?.length ?? 0 }
      for (const row of summaries) {
        const status = (row.overall_status ?? '').toLowerCase()
        if (status === 'present') next.present += 1
        else if (status === 'late') next.late += 1
        else if (status === 'incomplete') next.incomplete += 1
        else if (status === 'absent') next.absent += 1
      }
      setStats(next)
      setRecent((recentRes.data ?? []) as AttendanceRecord[])

      if (profile) {
        const { data: notes } = await supabase
          .from('notifications')
          .select('id,title,message')
          .eq('org_id', profile.org_id)
          .eq('user_id', profile.id)
          .eq('type', 'event')
          .eq('is_read', 0)
          .order('created_at', { ascending: false })
          .limit(5)
        if (active) setNotifications((notes ?? []) as Notification[])
      }
      if (active) setLoading(false)

    }
    void load()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, profile?.org_id, attempt])

  useEffect(() => {
    setPopupOpen(false)
    if (loading || !popupKey || !upcoming.length) return
    const timer = window.setTimeout(() => {
      try {
        const hiddenDay = localStorage.getItem(popupKey)
        if (hiddenDay === manilaDate()) return
        // Older versions saved event IDs without a dismissal date.
        if (hiddenDay === null) {
          const seen = JSON.parse(localStorage.getItem('digits_seen_events') || '[]')
          if (Array.isArray(seen) && upcoming.every(event => seen.includes(event.event_id))) {
            localStorage.setItem(popupKey, manilaDate())
            return
          }
        }
        setPopupOpen(true)
      } catch {
        // Avoid nagging users if browser storage is unavailable.
      }
    }, 600)
    return () => window.clearTimeout(timer)
  }, [loading, popupKey, upcoming])

  function savePopupChoice(hide: boolean) {
    if (!popupKey) return
    try {
      localStorage.setItem(popupKey, hide ? manilaDate() : '')
    } catch {
      // Closing the dialog must still work with storage disabled.
    }
  }

  function closePopup() {
    savePopupChoice(dontShowAgain)
    setPopupOpen(false)
  }

  async function dismissNotifications() {
    setNotifications([])
    if (!profile) return
    await supabase
      .from('notifications')
      .update({ is_read: 1 })
      .eq('user_id', profile.id)
      .eq('type', 'event')
      .eq('is_read', 0)
    window.dispatchEvent(new Event('atenza:notifications-read'))
  }

  const displayName = profile ? `${profile.first_name} ${profile.last_name}`.trim() : 'Student'

  return (
    <div className="dashboard-container">
      {notifications.length > 0 && (
        <div id="eventNotifBanner" className="event-notif-banner" role="status" aria-live="polite">
          <div className="event-notif-banner__head">
            <span className="event-notif-banner__title">
              📣 {notifications.length} new event{notifications.length === 1 ? '' : 's'} posted
            </span>
            <button
              type="button"
              id="dismissEventNotifs"
              className="event-notif-banner__close"
              aria-label="Dismiss event notifications"
              onClick={() => void dismissNotifications()}
            >
              ✕
            </button>
          </div>
          <div className="event-notif-banner__items">
            {notifications.map((note) => (
              <div className="event-notif-banner__item" key={note.id}>
                <strong>{note.title}</strong>
                <span className="small muted">{note.message}</span>
              </div>
            ))}
          </div>
          <a href="#upcomingSection" className="event-notif-banner__link">View upcoming events ↓</a>
        </div>
      )}

      {!loading && Object.values(failed).some(Boolean) && <div className="flash-message flash-warning" role="alert">
        Some dashboard data is unavailable. Check your connection.{' '}
        <button type="button" className="btn btn-sm" onClick={() => setAttempt(n => n + 1)}>Retry</button>
      </div>}

      <section className="welcome-section campus">
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="kicker">My attendance</div>
          <h1>Welcome, {profile?.first_name || displayName}</h1>
          <p className="welcome-sub">
            <span>{profile?.student_id ?? '—'}</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span>{profile?.section ?? '—'}</span>
            {profile?.year_level && profile.year_level !== 'N/A' && (
              <>
                <span style={{ opacity: 0.35 }}>•</span>
                <span>{profile.year_level}</span>
              </>
            )}
          </p>
          <div className="welcome-meta">
            {isAdminAccess ? (
              <span className="badge badge-admin">Admin Access</span>
            ) : canScan ? (
              <span className="badge badge-officer">Officer — {roles.join(', ')}</span>
            ) : (
              <span className="badge badge-muted">Student</span>
            )}
            {profile?.is_verified === 1 && <span className="status-badge status-present">Verified</span>}
          </div>
        </div>
      </section>

      <section aria-label="Attendance statistics" aria-busy={loading}>
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-icon"><CalendarDays /></div>
            <div className="stat-info">
              <span className="stat-value">{loading || failed.events ? '—' : stats.total}</span>
              <span className="stat-label">Total Events</span>
            </div>
          </div>
          <div className="stat-card stat-present">
            <div className="stat-icon"><CircleCheck /></div>
            <div className="stat-info">
              <span className="stat-value">{loading || failed.summary ? '—' : stats.present}</span>
              <span className="stat-label">Present</span>
            </div>
          </div>
          <div className="stat-card stat-late">
            <div className="stat-icon"><Clock3 /></div>
            <div className="stat-info">
              <span className="stat-value">{loading || failed.summary ? '—' : stats.late}</span>
              <span className="stat-label">Late</span>
            </div>
          </div>
          <div className="stat-card stat-incomplete">
            <div className="stat-icon"><CircleDashed /></div>
            <div className="stat-info">
              <span className="stat-value">{loading || failed.summary ? '—' : stats.incomplete}</span>
              <span className="stat-label">Incomplete</span>
            </div>
          </div>
          <div className="stat-card stat-absent">
            <div className="stat-icon"><CircleX /></div>
            <div className="stat-info">
              <span className="stat-value">{loading || failed.summary ? '—' : stats.absent}</span>
              <span className="stat-label">Absent</span>
            </div>
          </div>
        </div>
      </section>

      <section className="quick-actions" aria-label="Quick actions">
        <div className="section-header">
          <h2 className="section-title">Quick actions</h2>
        </div>
        <div className="action-grid">
          <Link to="/my-qr" className="action-card">
            <span className="action-icon"><QrCode /></span>
            <span className="action-label">Generate QR</span>
            <span className="small muted">For your next event</span>
          </Link>
          {canScan && (
            <Link to="/scan" className="action-card">
              <span className="action-icon"><ScanLine /></span>
              <span className="action-label">Scan QR</span>
              <span className="small muted">Record attendance</span>
            </Link>
          )}
          <Link to="/settings" className="action-card">
            <span className="action-icon"><Settings /></span>
            <span className="action-label">Settings</span>
            <span className="small muted">Password &amp; profile</span>
          </Link>
          {isAdminAccess ? (
            <Link to="/admin" className="action-card action-admin">
              <span className="action-icon"><ShieldCheck /></span>
              <span className="action-label">Admin Panel</span>
              <span className="small muted">Manage system</span>
            </Link>
          ) : canScan ? (
            <Link to="/officer" className="action-card">
              <span className="action-icon"><UserRoundCog /></span>
              <span className="action-label">Officer Hub</span>
              <span className="small muted">Events &amp; tools</span>
            </Link>
          ) : null}
          <Link to="/announcements" className="action-card">
            <span className="action-icon"><Megaphone /></span>
            <span className="action-label">Announcements</span>
            <span className="small muted">Push &amp; updates</span>
          </Link>
          {canScan && (
            <>
              <Link to="/analytics" className="action-card">
                <span className="action-icon"><ChartNoAxesCombined /></span>
                <span className="action-label">Analytics</span>
                <span className="small muted">{roles.some(role => FINANCE_ROLES.includes(role)) ? 'Sanctions and collections' : 'Attendance trends'}</span>
              </Link>
              <Link to="/archive" className="action-card">
                <span className="action-icon"><Archive /></span>
                <span className="action-label">Archive</span>
                <span className="small muted">Past events</span>
              </Link>
            </>
          )}
          {canCreate && (
            <Link to="/events" className="action-card action-admin">
              <span className="action-icon"><CalendarDays /></span>
              <span className="action-label">Events</span>
              <span className="small muted">Create &amp; manage</span>
            </Link>
          )}
        </div>
      </section>

      <section className="events-section" aria-label="Upcoming events" id="upcomingSection">
        <div className="section-header">
          <h2>Upcoming events</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {upcoming.length > 0 && (
              <span className="badge badge-muted" id="upcomingCount">{upcoming.length} scheduled</span>
            )}
          </div>
        </div>
        {loading ? (
          <div className="empty-state" role="status">Loading events…</div>
        ) : failed.events ? (
          <p className="empty-state">Upcoming events are unavailable.</p>
        ) : upcoming.length ? (
          <div className="events-list" id="eventsList">
            {upcoming.map((event) => (
              <div className="event-card" data-event-id={event.event_id} key={event.id}>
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
                  </div>
                </div>
                <div className="event-actions">
                  <Link to={`/my-qr?event_id=${event.event_id}`} className="btn btn-sm btn-primary">
                    🎫 Get QR
                  </Link>
                  <Link to={`/events/${event.event_id}`} className="btn btn-sm btn-ghost">Details</Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon"><CalendarDays /></div>
            <p>
              <strong>No upcoming events</strong>
              <br />
              Check back later or ask your officer to create one.
            </p>
            {canScan ? (
              <Link to="/officer" className="btn btn-sm btn-ghost">Go to Officer Hub</Link>
            ) : (
              <Link to="/my-qr" className="btn btn-sm btn-ghost">Generate QR</Link>
            )}
          </div>
        )}
      </section>

      <section className="events-section" aria-label="Recent attendance">
        <div className="section-header">
          <h2>Recent attendance</h2>
          <span className="small muted">Latest scans for your ID</span>
        </div>
        {loading ? <p role="status">Loading attendance…</p> : failed.recent ? (
          <p className="empty-state">Attendance history is unavailable.</p>
        ) : recent.length ? (
          <div className="table-responsive" style={{ border: 'none', boxShadow: 'none', padding: 0 }}>
            <table className="admin-table" style={{ minWidth: 520 }}>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Session</th>
                  <th>Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <strong style={{ color: 'var(--maroon-900)', fontSize: 16 }}>{record.event_id}</strong>
                      <br />
                      <span className="small muted">{record.student_name ?? ''}</span>
                    </td>
                    <td><span className="session-pill">{record.session_type}</span></td>
                    <td className="small muted">{manilaTimestamp(record.scan_time)}</td>
                    <td>
                      <span className={`status-badge status-${(record.status ?? '').toLowerCase()}`}>
                        {record.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon"><History /></div>
            <p>
              <strong>No attendance yet</strong>
              <br />
              Your scan history will appear here after your first event.
            </p>
            <Link to="/my-qr" className="btn btn-sm btn-primary">Generate your QR</Link>
          </div>
        )}
      </section>

      {popupOpen && upcoming.length > 0 && (
        <Modal id="eventsPopup" titleId="popupTitle" dismiss={closePopup}>
          <div className="modal-content modal-large">
            <div className="modal-head">
              <h2 id="popupTitle">📣 New Events — Generate Your QR</h2>
              <button className="close" type="button" aria-label="Close" onClick={closePopup}>×</button>
            </div>
            <div className="modal-body">
              <p className="small muted" style={{ marginBottom: 12 }}>
                Tap <strong>Get QR</strong> for the event you will attend. Each QR is unique per event
                &amp; student and works offline.
              </p>
              <div style={{ display: 'grid', gap: 10 }}>
                {upcoming.map((event) => (
                  <div className="event-card" style={{ margin: 0 }} data-event-id={event.event_id} key={event.id}>
                    <div className="event-info">
                      <h3>{event.event_name}</h3>
                      <p>📅 {event.event_date} • 📍 {event.venue || 'TBA'}</p>
                      <p className="small muted" style={{ marginTop: 4 }}>
                        {event.description || 'No description'}
                      </p>
                      <div className="event-meta">
                        {event.has_am_session === 1 && (
                          <span className="session-pill am">
                            🌅 AM {event.am_timein_start}-{event.am_timein_cutoff}
                          </span>
                        )}
                        {event.has_pm_session === 1 && (
                          <span className="session-pill pm">
                            🌇 PM {event.pm_timein_start}-{event.pm_timein_cutoff}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="event-actions" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                          closePopup()
                          navigate(`/my-qr?event_id=${event.event_id}`)
                        }}
                      >
                        🎫 Generate QR
                      </button>
                      <span className="small muted" style={{ textAlign: 'center' }}>{event.event_id}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="check-label small muted">
                  <input
                    type="checkbox"
                    checked={dontShowAgain}
                    onChange={(event) => {
                      setDontShowAgain(event.target.checked)
                      savePopupChoice(event.target.checked)
                    }}
                  />{' '}
                  Don't show again today
                </label>
                <div style={{ flex: 1 }} />
                <button className="btn btn-ghost" type="button" onClick={closePopup}>Close</button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
