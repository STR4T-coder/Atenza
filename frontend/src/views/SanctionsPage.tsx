import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canManageSanctions } from '../lib/types'
import { supabase } from '../lib/supabase'

interface Sanction {
  id: number
  sanction_id: string
  user_id: number
  student_id: string
  event_id: string
  amount: number
  reason: string
  status: string
  created_at: string
  users?: { first_name: string; last_name: string } | null
}

interface Ev {
  event_id: string
  event_name: string
  event_date: string
}

export default function SanctionsPage() {
  const { profile, roles } = useAuth()
  const manager = canManageSanctions(profile, roles)

  const [sanctions, setSanctions] = useState<Sanction[]>([])
  const [events, setEvents] = useState<Ev[]>([])
  const [selectedEvent, setSelectedEvent] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadSanctions = useCallback(async () => {
    setLoading(true)
    setError(null)
    let q = supabase
      .from('sanctions')
      .select('*, users:users!sanctions_user_id_fkey(first_name, last_name)')
      .order('created_at', { ascending: false })
    if (!manager && profile) q = q.eq('user_id', profile.id)
    if (statusFilter !== 'all') q = q.eq('status', statusFilter)
    if (selectedEvent) q = q.eq('event_id', selectedEvent)
    const { data, error: e } = await q
    if (e) setError(e.message)
    else {
      let rows = (data ?? []) as unknown as Sanction[]
      if (search.trim()) {
        const t = search.trim().toLowerCase()
        rows = rows.filter(
          (s) =>
            s.student_id.toLowerCase().includes(t) ||
            (s.users && `${s.users.first_name} ${s.users.last_name}`.toLowerCase().includes(t))
        )
      }
      setSanctions(rows)
    }
    setLoading(false)
  }, [manager, profile, statusFilter, selectedEvent, search])

  const loadEvents = useCallback(async () => {
    const { data } = await supabase
      .from('events')
      .select('event_id, event_name, event_date')
      .order('event_date', { ascending: false })
    setEvents((data ?? []) as Ev[])
  }, [])

  useEffect(() => {
    void loadSanctions()
  }, [loadSanctions])
  useEffect(() => {
    if (manager) void loadEvents()
  }, [manager, loadEvents])

  async function generate(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedEvent) return
    setError(null)
    setNotice(null)
    const { data, error: err } = await supabase.rpc('generate_sanctions', { p_event_id: selectedEvent })
    if (err) setError(err.message)
    else {
      setNotice(`Generated ${data} sanction(s).`)
      await loadSanctions()
    }
  }

  async function toggleStatus(s: Sanction) {
    const next = s.status === 'paid' ? 'unpaid' : 'paid'
    const { error: err } = await supabase.from('sanctions').update({ status: next }).eq('id', s.id)
    if (err) setError(err.message)
    else await loadSanctions()
  }

  const eventNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const ev of events) map.set(ev.event_id, ev.event_name)
    return map
  }, [events])

  const totals = useMemo(
    () => ({
      amount: sanctions.reduce((s, x) => s + Number(x.amount || 0), 0),
      unpaid: sanctions.filter((s) => s.status !== 'paid').length,
      paid: sanctions.filter((s) => s.status === 'paid').length,
    }),
    [sanctions]
  )

  return (
    <div className="admin-container">
      <section className="welcome-section">
        <div>
          <div className="kicker">Finance</div>
          <h1>Sanctions</h1>
          <p className="welcome-sub">
            ₱50 penalty for every missed or incomplete event attendance
          </p>
        </div>
        <div className="header-actions">
          <Link to="/" className="btn btn-ghost">← Dashboard</Link>
          {manager && <Link to="/analytics?view=sanctions" className="btn btn-ghost">Sanctions analytics</Link>}
        </div>
      </section>

      {error && (
        <div className="flash-message flash-danger" role="alert">{error}</div>
      )}
      {notice && (
        <div className="flash-message flash-success" role="status" aria-live="polite">{notice}</div>
      )}

      {manager && (
        <section className="admin-section">
          <div className="section-header">
            <h2>Generate Sanctions</h2>
            <span className="small muted">One 50-peso sanction per incomplete student</span>
          </div>
          <form className="prov-form" onSubmit={generate}>
            <div className="form-row" style={{ flex: '1 1 320px' }}>
              <label htmlFor="san-event">Event</label>
              <select
                id="san-event"
                value={selectedEvent}
                onChange={(e) => setSelectedEvent(e.target.value)}
                required
              >
                <option value="">Choose event…</option>
                {events.map((ev) => (
                  <option key={ev.event_id} value={ev.event_id}>
                    {ev.event_name} ({ev.event_date})
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" type="submit">Generate</button>
          </form>
          <p className="small muted" style={{ marginTop: 10 }}>
            Students with a time-in but no time-out (or no attendance at all) for the event are charged ₱50.
          </p>
        </section>
      )}

      <section className="admin-section">
        <div className="section-header">
          <h2>Filters</h2>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ margin: 0, minWidth: 160 }}>
            <label htmlFor="f-status">Status</label>
            <select id="f-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
            </select>
          </div>
          {manager && (
            <div className="form-group" style={{ margin: 0, minWidth: 220 }}>
              <label htmlFor="f-event">Event</label>
              <select id="f-event" value={selectedEvent} onChange={(e) => setSelectedEvent(e.target.value)}>
                <option value="">All events</option>
                {events.map((ev) => (
                  <option key={ev.event_id} value={ev.event_id}>{ev.event_name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="form-group" style={{ margin: 0, minWidth: 220 }}>
            <label htmlFor="f-search">Search student</label>
            <input
              id="f-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="name or student ID"
            />
          </div>
        </div>
      </section>

      <div className="admin-stats" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <div className="admin-stat-card">
          <div className="admin-stat-number">₱{totals.amount.toFixed(2)}</div>
          <div className="admin-stat-label">Total assessed</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-number">{totals.unpaid}</div>
          <div className="admin-stat-label">Unpaid</div>
        </div>
        <div className="admin-stat-card">
          <div className="admin-stat-number">{totals.paid}</div>
          <div className="admin-stat-label">Paid</div>
        </div>
      </div>

      <section className="admin-section admin-users-panel">
        <div className="section-header">
          <h2>{manager ? 'All Sanctions' : 'My Sanctions'}</h2>
          <span className="badge badge-muted">{sanctions.length} record(s)</span>
        </div>

        {loading ? (
          <p className="small muted">Loading…</p>
        ) : sanctions.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">⚖️</div>
            <p>
              <strong>No sanctions found</strong>
              <br />
              {manager
                ? 'Generate sanctions from a completed event to see records here.'
                : 'You have no sanctions on record.'}
            </p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Sanction ID</th>
                  <th>Student</th>
                  <th>Event</th>
                  <th>Reason</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Created</th>
                  {manager && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {sanctions.map((s) => (
                  <tr key={s.id}>
                    <td><strong style={{ color: 'var(--maroon-900)' }}>{s.sanction_id}</strong></td>
                    <td>
                      {s.users ? `${s.users.last_name}, ${s.users.first_name}` : s.student_id}
                      {s.users && <span className="small muted"> ({s.student_id})</span>}
                    </td>
                    <td>{eventNames.get(s.event_id) ?? s.event_id}</td>
                    <td className="small muted">{s.reason}</td>
                    <td>₱{Number(s.amount).toFixed(2)}</td>
                    <td>
                      <span className={`status-badge ${s.status === 'paid' ? 'status-active' : 'status-incomplete'}`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="small">{new Date(s.created_at).toLocaleDateString()}</td>
                    {manager && (
                      <td>
                        <button className="btn btn-sm btn-primary" type="button" onClick={() => void toggleStatus(s)}>
                          {s.status === 'paid' ? 'Mark unpaid' : 'Mark paid'}
                        </button>
                      </td>
                    )}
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
