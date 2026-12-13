import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { invalidateStudentEvents } from '../lib/studentEvents'
import { manilaDate } from '../lib/attendanceDate'
import type { AttendanceEvent } from '../lib/types'
import { canCreateEvents } from '../lib/types'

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

const STATUS_TABS = ['all', 'upcoming', 'active', 'completed', 'cancelled'] as const

export default function EventsPage() {
  const { profile, roles } = useAuth()
  const canCreate = canCreateEvents(profile, roles)

  const [events, setEvents] = useState<AttendanceEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<EventForm>({ ...BLANK_FORM })
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [filter, setFilter] = useState<(typeof STATUS_TABS)[number]>('all')

  async function load() {
    const { data, error: e } = await supabase
      .from('events')
      .select('*')
      .order('event_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200)
    if (e) setError(e.message)
    else setEvents(data ?? [])
  }

  useEffect(() => {
    void load()
  }, [])

  function setField<K extends keyof EventForm>(key: K, value: EventForm[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function createEvent(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.event_name.trim()) {
      setError('Event name is required.')
      return
    }
    if (!form.event_date) {
      setError('Event date is required.')
      return
    }
    setSaving(true)
    const { error: e2 } = await supabase.rpc('create_event', {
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
    if (e2) {
      setError(e2.message)
      return
    }
    invalidateStudentEvents()
    setForm({ ...BLANK_FORM })
    setShowForm(false)
    void load()
  }

  const filtered = (events ?? []).filter((e) => filter === 'all' || (e.status ?? 'upcoming') === filter)

  return (
    <div className="officer-dashboard">
      <section className="dashboard-header">
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="kicker">Events</div>
          <h1>Events</h1>
          <p className="welcome-text">
            <span>All attendance events</span>
            <span style={{ opacity: 0.35 }}>•</span>
            <span>{events?.length ?? 0} total</span>
          </p>
        </div>
        <div className="header-actions">
          <Link to="/officer" className="btn btn-ghost">← Officer Hub</Link>
          <Link to="/archive" className="btn btn-ghost">🗄️ Archive</Link>
          {canCreate && (
            <button type="button" className="btn btn-primary" onClick={() => {
              if (!form.event_date) setField('event_date', manilaDate())
              setShowForm(true)
            }}>
              ＋ Create Event
            </button>
          )}
        </div>
      </section>

      {error && <div className="flash-message flash-danger" role="alert" style={{ marginBottom: 12 }}>{error}</div>}

      <section className="events-section" aria-label="Event list">
        <div className="section-header">
          <h2>All Events</h2>
          <span className="badge badge-muted">{filtered.length} shown</span>
        </div>

        <div role="group" aria-label="Filter by status" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {STATUS_TABS.map((t) => {
            const count = (events ?? []).filter((e) => t === 'all' || (e.status ?? 'upcoming') === t).length
            return (
              <button
                key={t}
                type="button"
                className={`btn btn-sm ${filter === t ? 'btn-primary' : 'btn-ghost'}`}
                aria-pressed={filter === t}
                onClick={() => setFilter(t)}
              >
                {t === 'all' ? 'All' : t} ({count})
              </button>
            )
          })}
        </div>

        {!events ? (
          <p className="small muted">Loading…</p>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">📅</div>
            <p><strong>No events</strong><br />Nothing matches this filter.</p>
          </div>
        ) : (
          <div className="events-list">
            {filtered.map((e) => (
              <div className="event-card" key={e.id}>
                <div className="event-info">
                  <h3 title={e.event_name}>{e.event_name}</h3>
                  <p>
                    <span>📅 {e.event_date}</span>
                    <span style={{ opacity: 0.35 }}>•</span>
                    <span>📍 {e.venue || 'TBA'}</span>
                  </p>
                  <div className="event-meta">
                    <span className={`status-badge status-${(e.status ?? 'upcoming').toLowerCase()}`}>
                      {e.status ?? 'upcoming'}
                    </span>
                    {!!e.has_am_session && <span className="session-pill am">🌅 AM</span>}
                    {!!e.has_pm_session && <span className="session-pill pm">🌇 PM</span>}
                    <span className="small muted" style={{ marginLeft: 2 }}>{e.event_id}</span>
                  </div>
                </div>
                <div className="event-actions">
                  <Link to={`/events/${e.event_id}`} className="btn btn-sm btn-primary">View</Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {canCreate && (
        <div
          id="createEventModal"
          className={`modal${showForm ? ' open' : ''}`}
          aria-hidden={!showForm}
          role="dialog"
          aria-modal="true"
          aria-labelledby="createEventTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowForm(false)
          }}
        >
          <div className="modal-content modal-large">
            <div className="modal-head">
              <h2 id="createEventTitle">Create event</h2>
              <button type="button" className="close" aria-label="Close" onClick={() => setShowForm(false)}>×</button>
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
                      onChange={(e) => setField('event_name', e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="eventDate">Event Date (PHT) *</label>
                    <input
                      type="date"
                      id="eventDate"
                      value={form.event_date}
                      onChange={(e) => setField('event_date', e.target.value)}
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
                    onChange={(e) => setField('venue', e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="eventDescription">Description</label>
                  <textarea
                    id="eventDescription"
                    rows={2}
                    placeholder="Event details..."
                    value={form.description}
                    onChange={(e) => setField('description', e.target.value)}
                  />
                </div>

                <hr className="divider" />
                <h3>🌅 AM Session</h3>
                <div className="form-group" style={{ marginBottom: 10 }}>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={form.has_am_session}
                      onChange={(e) => setField('has_am_session', e.target.checked)}
                    />
                    Enable AM Session
                  </label>
                </div>
                {form.has_am_session && (
                  <div>
                    <div className="form-row">
                      <div className="form-group">
                        <label htmlFor="amTimeInStart">Time-In Start</label>
                        <input id="amTimeInStart" type="time" value={form.am_timein_start} onChange={(e) => setField('am_timein_start', e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="amTimeInCutoff">Time-In Cutoff</label>
                        <input id="amTimeInCutoff" type="time" value={form.am_timein_cutoff} onChange={(e) => setField('am_timein_cutoff', e.target.value)} />
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="form-group">
                        <label htmlFor="amTimeOutStart">Time-Out Start</label>
                        <input id="amTimeOutStart" type="time" value={form.am_timeout_start} onChange={(e) => setField('am_timeout_start', e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="amTimeOutCutoff">Time-Out Cutoff</label>
                        <input id="amTimeOutCutoff" type="time" value={form.am_timeout_cutoff} onChange={(e) => setField('am_timeout_cutoff', e.target.value)} />
                      </div>
                    </div>
                  </div>
                )}

                <hr className="divider" />
                <h3>🌇 PM Session</h3>
                <div className="form-group" style={{ marginBottom: 10 }}>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={form.has_pm_session}
                      onChange={(e) => setField('has_pm_session', e.target.checked)}
                    />
                    Enable PM Session
                  </label>
                </div>
                {form.has_pm_session && (
                  <div>
                    <div className="form-row">
                      <div className="form-group">
                        <label htmlFor="pmTimeInStart">Time-In Start</label>
                        <input id="pmTimeInStart" type="time" value={form.pm_timein_start} onChange={(e) => setField('pm_timein_start', e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="pmTimeInCutoff">Time-In Cutoff</label>
                        <input id="pmTimeInCutoff" type="time" value={form.pm_timein_cutoff} onChange={(e) => setField('pm_timein_cutoff', e.target.value)} />
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="form-group">
                        <label htmlFor="pmTimeOutStart">Time-Out Start</label>
                        <input id="pmTimeOutStart" type="time" value={form.pm_timeout_start} onChange={(e) => setField('pm_timeout_start', e.target.value)} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="pmTimeOutCutoff">Time-Out Cutoff</label>
                        <input id="pmTimeOutCutoff" type="time" value={form.pm_timeout_cutoff} onChange={(e) => setField('pm_timeout_cutoff', e.target.value)} />
                      </div>
                    </div>
                  </div>
                )}

                <div className="modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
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
