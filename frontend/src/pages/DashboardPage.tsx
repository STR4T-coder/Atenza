import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import type { AttendanceEvent } from '../lib/types'
import { canAccessAdminPanel, canCreateEvents } from '../lib/types'
import { supabase } from '../lib/supabase'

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
      <h2 className="page-title">Dashboard</h2>
      {error && <div className="flash flash-error">{error}</div>}
      {canCreate && <p className="muted">You can create events.</p>}
      {canAccessAdmin && <p className="muted">You have admin access.</p>}

      <h3 style={{ marginTop: '1rem', marginBottom: '.5rem' }}>Recent events</h3>
      {!events ? (
        <span className="spinner" />
      ) : events.length === 0 ? (
        <p className="muted">No events yet.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th className="muted" style={{ textAlign: 'left' }}>Event</th>
              <th className="muted" style={{ textAlign: 'left' }}>Date</th>
              <th className="muted" style={{ textAlign: 'left' }}>Venue</th>
              <th className="muted" style={{ textAlign: 'left' }}>Status</th>
              <th className="muted" style={{ textAlign: 'left' }}>QR</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} style={{ borderBottom: '1px solid #333' }}>
                <td>
                  <Link to={`/events/${e.event_id}`} style={{ textDecoration: 'none' }}>
                    {e.event_name}
                  </Link>
                </td>
                <td>{e.event_date}</td>
                <td>{e.venue ?? '-'}</td>
                <td>{e.status ?? 'upcoming'}</td>
                <td>
                  <Link to={`/my-qr?event_id=${e.event_id}`} style={{ textDecoration: 'none' }}>
                    My QR
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}