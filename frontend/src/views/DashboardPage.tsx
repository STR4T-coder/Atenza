import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  canAccessAdminPanel,
  canCreateEvents,
  canUseOfficerTools,
  type AttendanceEvent,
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

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

/** Port of `templates/dashboard.html`. */
export default function DashboardPage() {
  const { profile, roles } = useAuth()
  const navigate = useNavigate()

  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [stats, setStats] = useState<Stats>(EMPTY_STATS)
  const [recent, setRecent] = useState<AttendanceRecord[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [popupOpen, setPopupOpen] = useState(false)
  const [dontShowAgain, setDontShowAgain] = useState(true)

  const canScan = canUseOfficerTools(profile, roles)
  const isAdminAccess = canAccessAdminPanel(profile, roles)
  const canCreate = canCreateEvents(profile, roles)

  const upcoming = useMemo(() => {
    const today = todayIso()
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
        supabase
          .from('events')
          .select('*')
          .order('event_date', { ascending: true })
          .limit(200),
        profile
          ? supabase.from('attendance_summary').select('*').eq('student_id', profile.student_id)
          : Promise.resolve({ data: [], error: null }),
        profile
          ? supabase
              .from('attendance')
              .select('*')
              .eq('student_id', profile.student_id)
              .order('scan_time', { ascending: false })
              .limit(10)
          : Promise.resolve({ data: [], error: null }),
      ])
      if (!active) return
      if (eventsRes.error) setError(eventsRes.error.message)
      setEvents((eventsRes.data ?? []) as AttendanceEvent[])

      const summaries = (summaryRes.data ?? []) as AttendanceSummary[]
      const next: Stats = { ...EMPTY_STATS, total: (eventsRes.data ?? []).length }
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
          .select('*')
          .eq('user_id', profile.id)
          .eq('type', 'event')
          .eq('is_read', 0)
          .order('created_at', { ascending: false })
          .limit(5)
        if (active) setNotifications((notes ?? []) as Notification[])
      }
      if (active) setLoading(false)

      // One-time events popup: only when at least one upcoming event is unseen.
      try {
        const seen: string[] = JSON.parse(localStorage.getItem('digits_seen_events') || '[]')
        const hasUnseen = (eventsRes.data ?? []).some(
          (e) => e.event_date >= todayIso() && !seen.includes(e.event_id)
        )
        if (hasUnseen) window.setTimeout(() => active && setPopupOpen(true), 600)
      } catch {
        // localStorage unavailable — skip the popup
      }
    }
    void load()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id])

  function markEventsSeen() {
    try {
      const seen: string[] = JSON.parse(localStorage.getItem('digits_seen_events') || '[]')
      const set = new Set(seen)
      for (const event of upcoming) set.add(event.event_id)
      localStorage.setItem('digits_seen_events', JSON.stringify([...set]))
    } catch {
      // ignore
    }
  }

  function closePopup() {
    if (dontShowAgain) markEventsSeen()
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
  }

  async function markSeenThenGo(href: string) {
    markEventsSeen()
    navigate(href)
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

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      <section className="welcome-section">
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="kicker">Student Dashboard</div>
          <h1>Welcome, {displayName}!</h1>
          <p className="welcome-sub">
            <span>🆔 {profile?.student_id ?? '—'}</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span>🏷️ {profile?.section ?? '—'}</span>
            {profile?.year_level && (
              <>
                <span style={{ opacity: 0.35 }}>•</span>
                <span>🎓 {profile.year_level}</span>
              </>
            )}
          </p>
          <div className="welcome-meta">
            {isAdminAccess ? (
              <span className="badge badge-admin">Admin Access</span>
            ) : canScan ? (
              <span className="badge badge-officer">Officer — {roles.join(', ')}</span>
            ) : (
              <span className="badge badge-muted">Verified Student</span>
            )}
            {profile?.is_verified === 1 && <span className="status-badge status-present">Verified</span>}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <div style={{ width: 64, height: 64, borderRadius: '50%', overflow: 'hidden', border: '2px solid var(--gold)', background: 'var(--surface-2)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            {profile?.photo ? (
              <img src={profile.photo} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            ) : (
              <span style={{ fontWeight: 800, color: 'var(--maroon)', fontSize: 18 }}>
                {profile ? `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}` : '?'}
              </span>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Attendance statistics">
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-icon">📊</div>
            <div className="stat-info">
              <span className="stat-value">{stats.total}</span>
              <span className="stat-label">Total Events</span>
            </div>
          </div>
          <div className="stat-card stat-present">
            <div className="stat-icon">✅</div>
            <div className="stat-info">
              <span className="stat-value">{stats.present}</span>
              <span className="stat-label">Present</span>
            </div>
          </div>
          <div className="stat-card stat-late">
            <div className="stat-icon">⏰</div>
            <div className="stat-info">
              <span className="stat-value">{stats.late}</span>
              <span className="stat-label">Late</span>
            </div>
          </div>
          <div className="stat-card stat-incomplete">
            <div className="stat-icon">⚠️</div>
            <div className="stat-info">
              <span className="stat-value">{stats.incomplete}</span>
              <span className="stat-label">Incomplete</span>
            </div>
          </div>
          <div className="stat-card stat-absent">
            <div className="stat-icon">❌</div>
            <div className="stat-info">
              <span className="stat-value">{stats.absent}</span>
              <span className="stat-label">Absent</span>
            </div>
          </div>
        </div>
      </section>

      <section className="quick-actions" aria-label="Quick actions">
        <div className="section-header">
          <h2 className="section-title">⚡ Quick Actions</h2>
          <p className="small muted">Jump to what you need</p>
        </div>
        <div className="action-grid">
          <Link to="/my-qr" className="action-card">
            <span className="action-icon">🎫</span>
            <span className="action-label">Generate QR</span>
            <span className="small muted">For your next event</span>
          </Link>
          {canScan && (
            <Link to="/scan" className="action-card">
              <span className="action-icon">📷</span>
              <span className="action-label">Scan QR</span>
              <span className="small muted">Record attendance</span>
            </Link>
          )}
          <Link to="/settings" className="action-card">
            <span className="action-icon">⚙️</span>
            <span className="action-label">Settings</span>
            <span className="small muted">Password &amp; profile</span>
          </Link>
          {isAdminAccess ? (
            <Link to="/admin" className="action-card action-admin">
              <span className="action-icon">🛡️</span>
              <span className="action-label">Admin Panel</span>
              <span className="small muted">Manage system</span>
            </Link>
          ) : canScan ? (
            <Link to="/officer" className="action-card">
              <span className="action-icon">👔</span>
              <span className="action-label">Officer Hub</span>
              <span className="small muted">Events &amp; tools</span>
            </Link>
          ) : null}
          <Link to="/announcements" className="action-card">
            <span className="action-icon">📢</span>
            <span className="action-label">Announcements</span>
            <span className="small muted">Push &amp; updates</span>
          </Link>
          {canScan && (
            <>
              <Link to="/analytics" className="action-card">
                <span className="action-icon">📈</span>
                <span className="action-label">Analytics</span>
                <span className="small muted">Trends &amp; ML</span>
              </Link>
              <Link to="/archive" className="action-card">
                <span className="action-icon">🗄️</span>
                <span className="action-label">Archive</span>
                <span className="small muted">Past events</span>
              </Link>
            </>
          )}
          {canCreate && (
            <Link to="/events" className="action-card action-admin">
              <span className="action-icon">📅</span>
              <span className="action-label">Events</span>
              <span className="small muted">Create &amp; manage</span>
            </Link>
          )}
        </div>
      </section>

      <section className="events-section" aria-label="Upcoming events" id="upcomingSection">
        <div className="section-header">
          <h2>📅 Upcoming Events</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {upcoming.length > 0 && (
              <span className="badge badge-muted" id="upcomingCount">{upcoming.length} scheduled</span>
            )}
          </div>
        </div>
        {loading ? (
          <div className="empty-state"><span className="spinner" /></div>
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
            <div className="empty-state-icon">📭</div>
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
          <h2>🕘 Recent Attendance</h2>
          <span className="small muted">Latest scans for your ID</span>
        </div>
        {recent.length ? (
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
                    <td className="small muted">{record.scan_time?.slice(0, 16).replace('T', ' ') ?? ''}</td>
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
            <div className="empty-state-icon">📊</div>
            <p>
              <strong>No attendance yet</strong>
              <br />
              Your scan history will appear here after your first event.
            </p>
            <Link to="/my-qr" className="btn btn-sm btn-primary">Generate your QR</Link>
          </div>
        )}
      </section>

      {popupOpen && (
        <div
          id="eventsPopup"
          className="modal open"
          role="dialog"
          aria-modal="true"
          aria-labelledby="popupTitle"
          style={{ display: 'grid' }}
          onClick={(event) => event.target === event.currentTarget && closePopup()}
        >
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
                        onClick={() => void markSeenThenGo(`/my-qr?event_id=${event.event_id}`)}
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
                    onChange={(event) => setDontShowAgain(event.target.checked)}
                  />{' '}
                  Don't show again today
                </label>
                <div style={{ flex: 1 }} />
                <button className="btn btn-ghost" type="button" onClick={closePopup}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
