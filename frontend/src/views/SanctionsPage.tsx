import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { canManageSanctions } from '../lib/types'
import { supabase } from '../lib/supabase'
import { card, cardTitle, btnPrimary, btn, flash, flashError, flashSuccess, table, tableWrap, tableRow, thMuted, muted, pageTitle, input, fieldLabel, formRow } from '../lib/ui'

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

interface Ev { event_id: string; event_name: string; event_date: string }

export default function SanctionsPage() {
  const { profile } = useAuth()
  const manager = canManageSanctions(profile, profile?.roles ?? [])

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
    let q = supabase.from('sanctions').select('*, users:users(first_name, last_name)').order('created_at', { ascending: false })
    if (!manager && profile) q = q.eq('user_id', profile.id)
    if (statusFilter !== 'all') q = q.eq('status', statusFilter)
    if (selectedEvent) q = q.eq('event_id', selectedEvent)
    const { data, error: e } = await q
    if (e) setError(e.message)
    else {
      let rows = (data ?? []) as unknown as Sanction[]
      if (search.trim()) {
        const t = search.trim().toLowerCase()
        rows = rows.filter((s) => s.student_id.toLowerCase().includes(t) || (s.users && `${s.users.first_name} ${s.users.last_name}`.toLowerCase().includes(t)))
      }
      setSanctions(rows)
    }
    setLoading(false)
  }, [manager, profile, statusFilter, selectedEvent, search])

  const loadEvents = useCallback(async () => {
    const { data } = await supabase.from('events').select('event_id, event_name, event_date').order('event_date', { ascending: false })
    setEvents((data ?? []) as Ev[])
  }, [])

  useEffect(() => { void loadSanctions() }, [loadSanctions])
  useEffect(() => { if (manager) void loadEvents() }, [manager, loadEvents])

  async function generate(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedEvent) return
    setError(null); setNotice(null)
    const { data, error: err } = await supabase.rpc('generate_sanctions', { p_event_id: selectedEvent })
    if (err) setError(err.message)
    else { setNotice(`Generated ${data} sanction(s).`); await loadSanctions() }
  }

  async function toggleStatus(s: Sanction) {
    const next = s.status === 'paid' ? 'unpaid' : 'paid'
    const { error: err } = await supabase.from('sanctions').update({ status: next }).eq('id', s.id)
    if (err) setError(err.message)
    else await loadSanctions()
  }

  const total = sanctions.reduce((s, x) => s + Number(x.amount || 0), 0)

  return (
    <>
      <h1 className={pageTitle}>Sanctions</h1>
      {error && <div className={`${flash} ${flashError}`} role="alert">{error}</div>}
      {notice && <div className={`${flash} ${flashSuccess}`} role="status" aria-live="polite">{notice}</div>}

      {manager && (
        <div className={`${card} mb-4`}>
          <h2 className={cardTitle}>Generate sanctions for an event</h2>
          <form className="flex flex-wrap gap-3 items-end" onSubmit={generate}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="san-event">Event</label>
              <select id="san-event" className={input} value={selectedEvent} onChange={(e) => setSelectedEvent(e.target.value)}>
                <option value="">Choose event…</option>
                {events.map((ev) => (
                  <option key={ev.event_id} value={ev.event_id}>{ev.event_name} ({ev.event_date})</option>
                ))}
              </select>
            </div>
            <button className={btnPrimary} type="submit">Generate</button>
          </form>
          <p className={muted}>Creates a 50-peso sanction for every student who did not complete attendance for the event.</p>
        </div>
      )}

      <div className={`${card} mb-4`}>
        <h2 className={cardTitle}>Filters</h2>
        <div className="flex flex-wrap gap-3 items-end">
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="f-status">Status</label>
            <select id="f-status" className={input} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">All</option>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
            </select>
          </div>
          {manager && (
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="f-event">Event</label>
              <select id="f-event" className={input} value={selectedEvent} onChange={(e) => setSelectedEvent(e.target.value)}>
                <option value="">All events</option>
                {events.map((ev) => (
                  <option key={ev.event_id} value={ev.event_id}>{ev.event_name}</option>
                ))}
              </select>
            </div>
          )}
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="f-search">Search student</label>
            <input id="f-search" className={input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="name or student ID" />
          </div>
        </div>
      </div>

      <div className={card}>
        <h2 className={cardTitle}>{manager ? 'All sanctions' : 'My sanctions'}</h2>
        {loading && <p className={muted}>Loading…</p>}
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr className={tableRow}>
                <th scope="col" className={thMuted}>Sanction ID</th>
                <th scope="col" className={thMuted}>Student</th>
                <th scope="col" className={thMuted}>Event</th>
                <th scope="col" className={thMuted}>Amount</th>
                <th scope="col" className={thMuted}>Status</th>
                <th scope="col" className={thMuted}>Created</th>
                {manager && <th scope="col" className={thMuted}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {sanctions.map((s) => (
                <tr key={s.id} className={tableRow}>
                  <td>{s.sanction_id}</td>
                  <td>{s.users ? `${s.users.first_name} ${s.users.last_name}` : s.student_id}</td>
                  <td>{s.event_id}</td>
                  <td>₱{Number(s.amount).toFixed(2)}</td>
                  <td>{s.status}</td>
                  <td>{new Date(s.created_at).toLocaleDateString()}</td>
                  {manager && (
                    <td>
                      <button className={btn} type="button" onClick={() => void toggleStatus(s)}>
                        {s.status === 'paid' ? 'Mark unpaid' : 'Mark paid'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`${muted} mt-3`}>Total: ₱{total.toFixed(2)}</p>
      </div>
    </>
  )
}
