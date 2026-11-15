import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import type { AttendanceEvent } from '../lib/types'
import { canAccessAdminPanel, canCreateEvents } from '../lib/types'
import { supabase } from '../lib/supabase'
import { flash, flashError, link, muted, pageTitle, table, tableRow, tableWrap, thMuted } from '../lib/ui'

export default function DashboardPage() {
  const { profile, roles } = useAuth()
  const [events, setEvents] = useState<AttendanceEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setEvents(data ?? [])
      })
  }, [])

  const canCreate = canCreateEvents(profile, roles)
  const canAccessAdmin = canAccessAdminPanel(profile, roles)

  return (
    <div>
      <h2 className={`${pageTitle} mb-4`}>Dashboard</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
      {canCreate && <p className={muted}>You can create events.</p>}
      {canAccessAdmin && <p className={muted}>You have admin access.</p>}

      <h3 className="mt-4 mb-2">Recent events</h3>
      {!events ? (
        <span className="spinner" />
      ) : events.length === 0 ? (
        <p className={muted}>No events yet.</p>
      ) : (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={thMuted}>Event</th>
                <th scope="col" className={thMuted}>Date</th>
                <th scope="col" className={thMuted}>Venue</th>
                <th scope="col" className={thMuted}>Status</th>
                <th scope="col" className={thMuted}>QR</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className={tableRow}>
                  <td>
                    <Link to={`/events/${e.event_id}`} className={link}>
                      {e.event_name}
                    </Link>
                  </td>
                  <td>{e.event_date}</td>
                  <td>{e.venue ?? '-'}</td>
                  <td>{e.status ?? 'upcoming'}</td>
                  <td>
                    <Link to={`/my-qr?event_id=${e.event_id}`} className={link}>
                      My QR
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
