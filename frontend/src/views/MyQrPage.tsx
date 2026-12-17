import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { eventForQr, studentEvents, type StudentEvent } from '../lib/studentEvents'
import { buildQrPayload, generateQrDataUrl } from '../lib/qr'

/** Port of `templates/generate_qr.html`. */
export default function MyQrPage() {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const eventId = searchParams.get('event_id') ?? ''

  const [events, setEvents] = useState<StudentEvent[]>([])
  const [event, setEvent] = useState<StudentEvent | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!profile) return
    let active = true
    setEvents([])
    void studentEvents(profile).then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) setError(loadError.message)
      else setEvents(data.slice(0, 50))
    })
    return () => { active = false }
  }, [profile])

  useEffect(() => {
    setEvent(null)
    setQrDataUrl(null)
    setError(null)
    if (!eventId || !profile) return
    let active = true
    void eventForQr(profile, eventId)
      .then(async ({ data, error: loadError }) => {
        if (!active) return
        if (loadError || !data) {
          setError(loadError?.message ?? 'Event not found')
          return
        }
        setEvent(data)
        try {
          const url = await generateQrDataUrl(JSON.stringify(buildQrPayload(profile, data)))
          if (active) setQrDataUrl(url)
        } catch (e) {
          if (active) setError(String(e))
        }
      })
    return () => { active = false }
  }, [eventId, profile])

  const initials = profile ? `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`.toUpperCase() : '?'
  const downloadName = `DIGITS_QR_${(profile ? `${profile.first_name}_${profile.last_name}` : 'student').replace(/\s/g, '_')}.png`

  return (
    <div className="qr-generator-container">
      <h1>My QR code</h1>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      <div className="qr-generator-card">
        <div className="student-info">
          <div className="student-avatar">
            {profile?.photo ? (
              <img src={profile.photo} alt="Profile Photo" decoding="async" />
            ) : (
              <div className="avatar-placeholder" style={{ fontWeight: 800 }}>{initials}</div>
            )}
          </div>
          <div className="student-details">
            <h2>{profile ? `${profile.first_name} ${profile.last_name}` : 'Student'}</h2>
            <p>Student ID: <strong>{profile?.student_id ?? '—'}</strong></p>
            <p>Section: <strong>{profile?.section ?? '—'}</strong></p>
          </div>
        </div>

        <div className="qr-form">
          <div className="form-group">
            <label htmlFor="eventSelect">Select Event</label>
            <select
              id="eventSelect"
              value={eventId}
              onChange={(e) => setSearchParams(e.target.value ? { event_id: e.target.value } : {})}
              required
            >
              <option value="">-- Select an event --</option>
              {events.map((ev) => (
                <option key={ev.event_id} value={ev.event_id}>
                  {ev.event_name} - {ev.event_date}
                  {ev.has_am_session === 1 ? ' 🌅 AM' : ''}
                  {ev.has_pm_session === 1 ? ' 🌇 PM' : ''}
                </option>
              ))}
            </select>
          </div>

          <button type="button" className="btn btn-primary btn-block" disabled={!eventId}>
            🔲 Generate QR Code
          </button>
        </div>

        {event && (
          <div className="qr-result" style={{ display: 'block' }}>
            <div className="qr-display">
              <div className="qr-image-container">
                {qrDataUrl ? (
                  <img id="qrImage" src={qrDataUrl} alt="QR Code" />
                ) : (
                  <span role="status">Generating QR code…</span>
                )}
              </div>
              <div className="qr-info">
                <p><strong>{profile ? `${profile.first_name} ${profile.last_name}` : ''}</strong></p>
                <p>📚 <span>{profile?.section ?? ''}</span></p>
                <p>📅 <span>{event.event_name}</span></p>
              </div>
              <div className="qr-actions">
                {qrDataUrl && (
                  <a className="btn btn-primary" href={qrDataUrl} download={downloadName}>
                    💾 Download QR
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSearchParams({})}
                >
                  🔄 New QR
                </button>
              </div>
            </div>
          </div>
        )}

        {!event && (
          <p className="small muted" style={{ marginTop: 12 }}>
            Pick an event to show your QR code.
          </p>
        )}
      </div>

      <div className="qr-instructions">
        <h3>📌 Instructions</h3>
        <ul>
          <li>Select an event from the dropdown</li>
          <li>Click &quot;Generate QR Code&quot;</li>
          <li>Your QR code will appear with your name, section and profile</li>
          <li>Download and save your QR code</li>
          <li>Present this QR code to the officer at the event</li>
        </ul>
      </div>
    </div>
  )
}
