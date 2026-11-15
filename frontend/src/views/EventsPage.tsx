import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { AttendanceEvent } from '../lib/types'
import { canCreateEvents } from '../lib/types'
import {
  btnPrimary,
  card,
  fieldLabel,
  flash,
  flashError,
  formRow,
  grid2,
  input,
  link,
  muted,
  pageTitle,
  table,
  tableRow,
  tableWrap,
  textarea,
  thMuted,
} from '../lib/ui'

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
  event_date: new Date().toISOString().slice(0, 10),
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
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .order('event_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) setError(error.message)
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
      setError(error.message)
      return
    }
    setForm({ ...BLANK_FORM })
    setShowForm(false)
    void load()
  }

  return (
    <div>
      <h2 className={`${pageTitle} mb-4`}>Events</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}

      {canCreate && (
        <div className="mb-4">
          <button className={btnPrimary} type="button" aria-expanded={showForm} aria-controls="event-form" onClick={() => setShowForm((s) => !s)}>
            {showForm ? 'Close form' : '+ New event'}
          </button>
        </div>
      )}

      {canCreate && showForm && (
        /* legacy: .card (margin: 2rem auto) with an inline 1.5rem bottom override */
        <form id="event-form" className={`${card} mx-auto mt-8 mb-6`} onSubmit={createEvent}>
          <h3>Create event</h3>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="event-name">Event name</label>
            <input
              id="event-name"
              className={input}
              value={form.event_name}
              onChange={(e) => setField('event_name', e.target.value)}
              placeholder="Intramurals 2026 Opening"
              required
            />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="event-description">Description</label>
            <textarea
              id="event-description"
              className={textarea}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              rows={2}
            />
          </div>
          <div className={grid2}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="event-date">Date</label>
              <input
                id="event-date"
                className={input}
                type="date"
                value={form.event_date}
                onChange={(e) => setField('event_date', e.target.value)}
                required
              />
            </div>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="event-venue">Venue</label>
              <input
                id="event-venue"
                className={input}
                value={form.venue}
                onChange={(e) => setField('venue', e.target.value)}
                placeholder="Gymnasium"
              />
            </div>
          </div>

          <div className={`${formRow} flex gap-6`}>
            <label className="mb-1 flex items-center gap-[.4rem] text-[.8rem] text-muted">
              <input
                type="checkbox"
                checked={form.has_am_session}
                onChange={(e) => setField('has_am_session', e.target.checked)}
              />
              AM session
            </label>
            <label className="mb-1 flex items-center gap-[.4rem] text-[.8rem] text-muted">
              <input
                type="checkbox"
                checked={form.has_pm_session}
                onChange={(e) => setField('has_pm_session', e.target.checked)}
              />
              PM session
            </label>
          </div>

          {(form.has_am_session || form.has_pm_session) && (
            <div className={grid2}>
              {form.has_am_session && (
                <div>
                  <h4 className="my-2">AM</h4>
                  {(
                    [
                      ['am_timein_start', 'Time-in starts'],
                      ['am_timein_cutoff', 'Time-in cutoff'],
                      ['am_timeout_start', 'Time-out starts'],
                      ['am_timeout_cutoff', 'Time-out cutoff'],
                    ] as const
                  ).map(([key, label]) => (
                    <div className={formRow} key={key}>
                      <label className={fieldLabel} htmlFor={`event-${key}`}>{label}</label>
                      <input
                        id={`event-${key}`}
                        className={input}
                        type="time"
                        value={form[key]}
                        onChange={(e) => setField(key, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              )}
              {form.has_pm_session && (
                <div>
                  <h4 className="my-2">PM</h4>
                  {(
                    [
                      ['pm_timein_start', 'Time-in starts'],
                      ['pm_timein_cutoff', 'Time-in cutoff'],
                      ['pm_timeout_start', 'Time-out starts'],
                      ['pm_timeout_cutoff', 'Time-out cutoff'],
                    ] as const
                  ).map(([key, label]) => (
                    <div className={formRow} key={key}>
                      <label className={fieldLabel} htmlFor={`event-${key}`}>{label}</label>
                      <input
                        id={`event-${key}`}
                        className={input}
                        type="time"
                        value={form[key]}
                        onChange={(e) => setField(key, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <button className={btnPrimary} type="submit" disabled={saving} aria-busy={saving} aria-label={saving ? 'Creating event' : undefined}>
            {saving ? <span className="spinner" /> : 'Create event'}
          </button>
        </form>
      )}

      {!events ? (
        <span className="spinner" />
      ) : events.length === 0 ? (
        <p className={muted}>No events yet.</p>
      ) : (
        <>
          {/* `.tabs` / `.tab` / `.tab-active` never had any CSS — these render
              as native buttons, unchanged by the migration. They filter one
              list rather than switching panels, so they expose `aria-pressed`
              instead of a tablist (WCAG 4.1.2). */}
          <div role="group" aria-label="Filter by status" className="mb-4">
            {STATUS_TABS.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={filter === t}
                onClick={() => setFilter(t)}
              >
                {t === 'all' ? 'All' : t} ({events.filter((e) => t === 'all' || (e.status ?? 'upcoming') === t).length})
              </button>
            ))}
          </div>
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={thMuted}>Event</th>
                <th scope="col" className={thMuted}>Date</th>
                <th scope="col" className={thMuted}>Venue</th>
                <th scope="col" className={thMuted}>Sessions</th>
                <th scope="col" className={thMuted}>Status</th>
              </tr>
            </thead>
            <tbody>
              {events
                .filter((e) => filter === 'all' || (e.status ?? 'upcoming') === filter)
                .map((e) => (
                  <tr key={e.id} className={tableRow}>
                    <td>
                      <Link to={`/events/${e.event_id}`} className={link}>
                        {e.event_name}
                      </Link>
                    </td>
                    <td>{e.event_date}</td>
                    <td>{e.venue || '-'}</td>
                    <td>
                      {e.has_am_session ? 'AM' : ''}
                      {e.has_am_session && e.has_pm_session ? ' + ' : ''}
                      {e.has_pm_session ? 'PM' : ''}
                      {!e.has_am_session && !e.has_pm_session ? '-' : ''}
                    </td>
                    <td>{e.status ?? 'upcoming'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  )
}
