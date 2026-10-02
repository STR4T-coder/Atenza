import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Html5Qrcode } from 'html5-qrcode'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { SESSION_TYPES, isAdmin, type AttendanceEvent, type AttendanceRecord } from '../lib/types'
import { parseQrPayload } from '../lib/qr'
import { countPendingScans, enqueueScan, flushPendingScans, onNetworkChange } from '../lib/offline'

const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM Time-in',
  am_out: 'AM Time-out',
  pm_in: 'PM Time-in',
  pm_out: 'PM Time-out',
}

export default function ScanPage() {
  const { profile } = useAuth()
  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [selectedEvent, setSelectedEvent] = useState<string>('')
  const [sessionType, setSessionType] = useState<string>('am_in')
  const [scannerRunning, setScannerRunning] = useState(false)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [manualId, setManualId] = useState('')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<AttendanceRecord[]>([])
  const [pendingCount, setPendingCount] = useState(0)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const processingRef = useRef(false)

  async function refreshPending() {
    setPendingCount(await countPendingScans())
  }

  useEffect(() => {
    void refreshPending()
    const unsub = onNetworkChange((online) => {
      if (online) {
        void flushPendingScans(supabase)
          .then(async (res) => {
            await refreshPending()
            // Replayed scans just landed on the server — pull them into the
            // feed so they appear without a manual page refresh.
            if (res.replayed + res.duplicates > 0 && selectedEvent) {
              await loadRecent(selectedEvent)
            }
          })
          .catch(() => undefined)
      }
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEvent])

  // The events effect below loads the recent feed on mount, which can land
  // before AuthContext has resolved `profile`. Re-run once the profile arrives
  // so the officer-scoped filter applies instead of briefly showing every scan.
  useEffect(() => {
    if (profile && selectedEvent) void loadRecent(selectedEvent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id])

  useEffect(() => {
    supabase
      .from('events')
      .select('*')
      .order('event_date', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (error) {
          setFlash({ kind: 'err', text: error.message })
          return
        }
        setEvents(data ?? [])
        if (data?.length) {
          if (!selectedEvent) setSelectedEvent(data[0].event_id)
          void loadRecent(data[0].event_id)
        }
      })
    return () => {
      void stopScanner()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pickEvent(eventId: string) {
    setSelectedEvent(eventId)
    await loadRecent(eventId)
  }

  async function loadRecent(eventId: string) {
    // Last 20 scans for the chosen event. Non-admin officers see only their own
    // scans (attendance.scanned_by = users.id, written by both the record_scan RPC
    // and Flask session['user_id']); admins keep the full event feed.
    // Never rejects: a network/RLS hiccup here must NOT surface as an unhandled
    // promise rejection (the mount lane calls this fire-and-forget, so a throw
    // would trip the dev overlay / failed render). Swallow into the flash lane.
    try {
      let query = supabase
        .from('attendance')
        .select('*')
        .eq('event_id', eventId)
      if (profile && !isAdmin(profile)) query = query.eq('scanned_by', profile.id)
      const { data, error } = await query
        .order('scan_time', { ascending: false })
        .limit(20)
      if (!error) setRecent(data ?? [])
    } catch (e) {
      await flashMsg('err', `Recent scans unavailable: ${String(e)}`)
    }
  }

  async function handleDecode(decodedText: string) {
    if (processingRef.current) return
    const payload = parseQrPayload(decodedText)
    if (!payload) {
      await flashMsg('err', 'Not a DIGITS QR code.')
      return
    }
    if (payload.eventId !== selectedEvent) {
      await flashMsg('err', 'QR code is for a different event.')
      return
    }
    await performScan(payload.studentId)
  }

  async function performScan(studentId: string) {
    if (!selectedEvent) {
      await flashMsg('err', 'Pick an event first.')
      return
    }
    if (!navigator.onLine) {
      await enqueueScan({
        student_id: studentId,
        event_id: selectedEvent,
        session_type: sessionType,
        scan_time: new Date().toISOString(),
      })
      await refreshPending()
      await flashMsg('ok', `Queued ${studentId} for ${SESSION_LABELS[sessionType]} (offline).`)
      return
    }
    processingRef.current = true
    setBusy(true)
    const { data, error } = await supabase.rpc('record_scan', {
      p_student_id: studentId,
      p_event_id: selectedEvent,
      p_session_type: sessionType,
    })
    setBusy(false)
    processingRef.current = false
    if (error) {
      // Lost connection mid-request — queue instead of losing the scan.
      if (/fetch|network|Failed to fetch|load failed/i.test(error.message)) {
        await enqueueScan({
          student_id: studentId,
          event_id: selectedEvent,
          session_type: sessionType,
          scan_time: new Date().toISOString(),
        })
        await refreshPending()
        await flashMsg('ok', `Queued ${studentId} for ${SESSION_LABELS[sessionType]} (reconnect to replay).`)
        return
      }
      const alreadyMsgs = ['already scanned', 'duplicate']
      const text = alreadyMsgs.some((m) => error.message.toLowerCase().includes(m))
        ? `${studentId} already scanned for ${sessionType}.`
        : error.message
      await flashMsg('err', text)
      return
    }
    const res = data as { student_name?: string; attendance_status?: string; section?: string }
    await loadRecent(selectedEvent)
    await flashMsg(
      'ok',
      `✔ ${res.student_name ?? studentId} — ${res.attendance_status ?? 'Present'} (${SESSION_LABELS[sessionType]})`
    )
  }

  async function startScanner() {
    if (scannerRef.current) return
    const scanner = new Html5Qrcode('qr-scanner')
    scannerRef.current = scanner
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (text) => void handleDecode(text),
        () => {
          /* ignore per-frame errors */
        }
      )
      setScannerRunning(true)
    } catch (e) {
      setFlash({ kind: 'err', text: `Camera unavailable: ${String(e)}` })
      scannerRef.current = null
    }
  }

  async function stopScanner() {
    const scanner = scannerRef.current
    scannerRef.current = null
    if (scanner) {
      if (scanner.isScanning) {
        try {
          await scanner.stop()
        } catch {
          /* noop */
        }
      }
      try {
        scanner.clear()
      } catch {
        /* noop */
      }
    }
    setScannerRunning(false)
  }

  async function flashMsg(kind: 'ok' | 'err', text: string) {
    setFlash({ kind, text })
    await new Promise((r) => setTimeout(r, 2600))
    setFlash((f) => (f?.text === text ? null : f))
  }

  return (
    <div>
      <h2 className="page-title">Scan QR</h2>
      {flash && (
        <div className={flash.kind === 'ok' ? 'flash flash-success' : 'flash flash-error'}>
          {flash.text}
        </div>
      )}

      {pendingCount > 0 && (
        <div className="flash flash-info" style={{ marginBottom: '1rem' }}>
          {pendingCount} scan(s) queued offline —{' '}
          <Link to="/offline" style={{ textDecoration: 'none' }}>review & replay</Link>
        </div>
      )}

      <div className="grid-2">
        <div className="form-row">
          <label>Event</label>
          <select value={selectedEvent} onChange={(e) => void pickEvent(e.target.value)}>
            {events.map((ev) => (
              <option key={ev.event_id} value={ev.event_id}>
                {ev.event_name} — {ev.event_date}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label>Session type</label>
          <select value={sessionType} onChange={(e) => setSessionType(e.target.value)}>
            {SESSION_TYPES.map((s) => (
              <option key={s} value={s}>
                {SESSION_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card" style={{ margin: '1rem 0' }}>
        {!scannerRunning ? (
          <div style={{ textAlign: 'center', padding: '1rem' }}>
            <button className="btn btn-primary" type="button" onClick={startScanner}>
              Start camera scanner
            </button>
          </div>
        ) : (
          <>
            <div id="qr-scanner" style={{ width: '100%', maxWidth: 360, margin: '0 auto' }} />
            <div style={{ textAlign: 'center', marginTop: '.5rem' }}>
              <button className="btn" type="button" onClick={stopScanner}>
                Stop camera
              </button>
            </div>
          </>
        )}
      </div>

      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!/^\d{7}$/.test(manualId)) {
            await flashMsg('err', 'Manual entry must be a 7-digit student ID.')
            return
          }
          await performScan(manualId)
          setManualId('')
        }}
        style={{ margin: '1rem 0' }}
      >
        <h3>Manual entry</h3>
        <div style={{ display: 'flex', gap: '.5rem', alignItems: 'flex-end' }}>
          <div className="form-row" style={{ flex: 1, margin: 0 }}>
            <label>Student ID (7 digits)</label>
            <input
              value={manualId}
              onChange={(e) => setManualId(e.target.value.replace(/\D/g, '').slice(0, 7))}
              placeholder="2402417"
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <span className="spinner" /> : 'Record'}
          </button>
        </div>
        <p className="muted" style={{ marginTop: '.5rem' }}>
          Recording as {profile?.student_id} • {profile?.first_name} {profile?.last_name}
        </p>
      </form>

      <section className="scan-queue" aria-live="polite" aria-label="Latest completed scans">
        <div className="scan-queue-heading">
          <div>
            <p className="scan-queue-kicker">Live feed</p>
            <h3>Scan queue</h3>
          </div>
          <span className="scan-queue-count">{recent.length > 5 ? '5+' : recent.length}</span>
        </div>
        {recent.length === 0 ? (
          <p className="muted">Completed scans will appear here.</p>
        ) : (
          <div className="scan-queue-list">
            {recent.slice(0, 5).map((record, index) => (
              <div className="scan-queue-item" key={record.id}>
                <span className="scan-queue-index">{String(index + 1).padStart(2, '0')}</span>
                <div className="scan-queue-person">
                  <strong>{record.student_name || record.student_id}</strong>
                  <span>{record.student_id} · {record.section || 'No section'}</span>
                </div>
                <div className="scan-queue-meta">
                  <span className="scan-queue-status">{record.status}</span>
                  <span>{SESSION_LABELS[record.session_type] ?? record.session_type}</span>
                </div>
                <time dateTime={record.scan_time}>
                  {record.scan_time?.replace('T', ' ').slice(11, 19)}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>

      <h3 style={{ marginBottom: '.5rem' }}>Recent scans — {selectedEvent}</h3>
      {recent.length === 0 ? (
        <p className="muted">No scans recorded for this event yet.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th className="muted" style={{ textAlign: 'left' }}>Time</th>
              <th className="muted" style={{ textAlign: 'left' }}>Student</th>
              <th className="muted" style={{ textAlign: 'left' }}>Section</th>
              <th className="muted" style={{ textAlign: 'left' }}>Session</th>
              <th className="muted" style={{ textAlign: 'left' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid #333' }}>
                <td>{r.scan_time?.replace('T', ' ').slice(0, 19)}</td>
                <td>{r.student_name}</td>
                <td>{r.section}</td>
                <td>{SESSION_LABELS[r.session_type] ?? r.session_type}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}