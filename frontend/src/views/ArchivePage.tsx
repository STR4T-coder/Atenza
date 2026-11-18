import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { card, cardTitle, flash, flashError, muted, pageTitle, table, tableWrap, tableRow, thMuted } from '../lib/ui'

interface ArchivedEvent { event_id: string; event_name: string; event_date: string; venue: string | null; status: string }

export default function ArchivePage() {
  const { profile } = useAuth()
  const [events, setEvents] = useState<ArchivedEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!profile) return
    setLoading(true)
    supabase
      .from('events')
      .select('event_id, event_name, event_date, venue, status')
      .in('status', ['completed', 'cancelled'])
      .order('event_date', { ascending: false })
      .then(({ data, error: e }) => {
        if (e) setError(e.message)
        else setEvents((data ?? []) as ArchivedEvent[])
        setLoading(false)
      })
  }, [profile])

  return (
    <>
      <h1 className={pageTitle}>Archive</h1>
      {error && <div className={`${flash} ${flashError}`} role="alert">{error}</div>}
      <div className={card}>
        <h2 className={cardTitle}>Completed & cancelled events</h2>
        {loading && <p className={muted}>Loading…</p>}
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr className={tableRow}>
                <th scope="col" className={thMuted}>Event</th>
                <th scope="col" className={thMuted}>Date</th>
                <th scope="col" className={thMuted}>Venue</th>
                <th scope="col" className={thMuted}>Status</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.event_id} className={tableRow}>
                  <td>{ev.event_name}</td>
                  <td>{ev.event_date}</td>
                  <td>{ev.venue ?? '—'}</td>
                  <td>{ev.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && events.length === 0 && <p className={muted}>No archived events.</p>}
      </div>
    </>
  )
}
