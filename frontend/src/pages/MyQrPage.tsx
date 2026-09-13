import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { AttendanceEvent } from '../lib/types'
import { buildQrPayload, generateQrDataUrl } from '../lib/qr'

export default function MyQrPage() {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const eventId = searchParams.get('event_id') ?? ''

  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [event, setEvent] = useState<AttendanceEvent | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('events')
      .select('*')
      .order('event_date', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setEvents(data ?? [])
      })
  }, [])

  useEffect(() => {
    setEvent(null)
    setQrDataUrl(null)
    if (!eventId || !profile) return
    supabase
      .from('events')
      .select('*')
      .eq('event_id', eventId)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (error || !data) {
          setError(error?.message ?? 'Event not found')
          return
        }
        setEvent(data)
        try {
          const url = await generateQrDataUrl(JSON.stringify(buildQrPayload(profile, data)))
          setQrDataUrl(url)
        } catch (e) {
          setError(String(e))
        }
      })
  }, [eventId, profile])

  if (error) return <div className="flash flash-error">{error}</div>

  return (
    <div>
      <h2 className="page-title">My attendance QR</h2>
      <div className="form-row">
        <label>Choose event</label>
        <select
          value={eventId}
          onChange={(e) => setSearchParams(e.target.value ? { event_id: e.target.value } : {})}
        >
          <option value="">Select an event…</option>
          {events.map((ev) => (
            <option key={ev.event_id} value={ev.event_id}>
              {ev.event_name} — {ev.event_date}
            </option>
          ))}
        </select>
      </div>

      {!event && <p className="muted" style={{ marginTop: '1rem' }}>Pick an event to show your QR code.</p>}

      {event && (
        <div className="card text-center" style={{ marginTop: '1rem', maxWidth: 420 }}>
          <h3>{event.event_name}</h3>
          <p className="muted">
            {event.event_date} • {event.venue || 'TBA'}
          </p>
          {qrDataUrl ? (
            <>
              <img
                src={qrDataUrl}
                alt="Attendance QR"
                style={{ width: 260, height: 260, borderRadius: 8, backgroundColor: '#FFD700' }}
              />
              <p className="muted">
                Show this to the officer at the event entrance to record your attendance.
              </p>
            </>
          ) : (
            <span className="spinner" />
          )}
        </div>
      )}

      <p style={{ marginTop: '1rem' }}>
        <Link to="/" style={{ textDecoration: 'none' }}>&larr; Dashboard</Link>
      </p>
    </div>
  )
}