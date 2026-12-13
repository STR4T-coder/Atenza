import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Html5Qrcode } from 'html5-qrcode'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { SESSION_TYPES, isAdmin, type AttendanceEvent, type AttendanceRecord } from '../lib/types'
import { parseQrPayload } from '../lib/qr'
import { Camera, RefreshCw, Square } from 'lucide-react'
import { manilaDate, manilaTimestamp } from '../lib/attendanceDate'
import { useOfflineMode } from '../lib/useOfflineMode'
import {
  enqueueScan,
  flushPendingScans,
  listPendingScans,
  onNetworkChange,
} from '../lib/offline'


const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM Time-in',
  am_out: 'AM Time-out',
  pm_in: 'PM Time-in',
  pm_out: 'PM Time-out',
}

export default function ScanPage() {
  const { user, profile } = useAuth()
  if (!user || user.id !== profile?.auth_user_id) return <p>Waiting for your officer profile…</p>
  return <Scanner key={`${user.id}:${profile.org_id}:${profile.id}`} uid={user.id} />
}

function Scanner({ uid }: { uid: string }) {
  const { profile } = useAuth()
  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [selectedEvent, setSelectedEvent] = useState<string>('')
  const [savedDate, setSavedDate] = useState('')
  const eventDate = events.find(event => event.event_id === selectedEvent)?.event_date ?? savedDate
  const [sessionType, setSessionType] = useState<string>('am_in')
  const [scannerRunning, setScannerRunning] = useState(false)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [manualId, setManualId] = useState('')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<Pick<AttendanceRecord, 'id' | 'student_id' | 'student_name' | 'section' | 'session_type' | 'scan_time' | 'status'>[]>([])
  const [pendingCount, setPendingCount] = useState<number | null>(null)
  const [readError, setReadError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [needsReviewCount, setNeedsReviewCount] = useState(0)
  const [enqueueError, setEnqueueError] = useState<string | null>(null)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const processingRef = useRef(false)

  const currentUserId = profile?.id ?? null
  const currentOrgId = profile?.org_id ?? null
  const { enabled: offlineMode, paused, toggle } = useOfflineMode(uid, currentOrgId, currentUserId)
  const [modeError, setModeError] = useState('')
  const SELECTED_EVENT_STORAGE_KEY = `digits-scan-selected-event:${import.meta.env.VITE_SUPABASE_URL}:${currentOrgId}:${currentUserId}`

  async function refreshPending() {
    try {
      const pending = await listPendingScans(currentUserId, currentOrgId, uid)
      setPendingCount(pending.length)
      setNeedsReviewCount(pending.filter(s => s.status !== 'queued').length)
      setReadError('')
    } catch (e) {
      setPendingCount(null)
      setNeedsReviewCount(0)
      setReadError(`Queue unavailable: ${String(e)}`)
    }
  }

  useEffect(() => {
    void refreshPending()
    const unsub = onNetworkChange((online) => {
      setOnline(online)
      if (online && !paused()) {
        void flushPendingScans(supabase, currentUserId, currentOrgId, uid, paused)
          .then(async (res) => {
            await refreshPending()
            if (Object.values(res).some(Boolean)) setFlash({ kind: res.retryable || res.needs_review || res.dismissed ? 'err' : 'ok', text:
              `Synced ${res.synced}, duplicates ${res.duplicate}, retry ${res.retryable}, sent for review ${res.needs_review}, dismissed ${res.dismissed}.` })
            // Replayed scans just landed on the server — pull them into the
            // feed so they appear without a manual page refresh.
            if ((res.synced + res.duplicate + res.needs_review) > 0 && selectedEvent) {
              await loadRecent(selectedEvent)
            }
          })
          .catch(e => { setEnqueueError(`Sync interrupted: ${String(e)}`); void refreshPending() })
      }
    })
    window.addEventListener('focus', refreshPending)
    return () => { unsub(); window.removeEventListener('focus', refreshPending) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEvent, currentUserId, currentOrgId, paused])

  // Re-run the recent-feed load once the profile arrives so the
  // officer-scoped filter applies instead of briefly showing every scan.
  useEffect(() => {
    if (profile && selectedEvent && navigator.onLine) void loadRecent(selectedEvent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, selectedEvent])

  useEffect(() => {
    let saved = ''
    try {
      saved = localStorage.getItem(SELECTED_EVENT_STORAGE_KEY) ?? ''
      if (saved) {
        setSelectedEvent(saved)
        setSavedDate(localStorage.getItem(`${SELECTED_EVENT_STORAGE_KEY}:${saved}:date`) ?? '')
      }
    } catch { setEnqueueError('Cannot restore your event. Select it online.') }
    if (!navigator.onLine) return () => { void stopScanner() }
    supabase
      .from('events')
      .select('*')
      .eq('org_id', currentOrgId)
      .not('status', 'in', '(completed,cancelled)')
      .order('event_date', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (error) {
          setFlash({ kind: 'err', text: error.message })
          return
        }
        setEvents(data ?? [])
        if (saved && !data?.some(e => e.event_id === saved)) void pickEvent('')
      })
    return () => {
      void stopScanner()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pickEvent(eventId: string) {
    setSelectedEvent(eventId)
    const date = events.find(event => event.event_id === eventId)?.event_date ?? ''
    setSavedDate(date)
    try {
      if (date) localStorage.setItem(`${SELECTED_EVENT_STORAGE_KEY}:${eventId}:date`, date)
      localStorage.setItem(SELECTED_EVENT_STORAGE_KEY, eventId)
    } catch {
      setEnqueueError('Cannot save event selection. Keep this tab open.')
    }
    setRecent([])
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
        .select('id,student_id,student_name,section,session_type,scan_time,status')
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

  async function performScan(studentId: string): Promise<boolean> {
    if (processingRef.current) return false
    setEnqueueError(null)
    if (!selectedEvent || !currentUserId || !currentOrgId) {
      await flashMsg('err', 'Pick an event first.')
      return false
    }
    const captured = new Date()
    const today = manilaDate(captured)
    if (eventDate !== today) {
      setFlash({ kind: 'err', text: eventDate
        ? `Event date: ${eventDate}. Today: ${today} PHT. Select today's event before scanning.`
        : 'Event date unavailable. Reconnect and select your event first.' })
      return false
    }
    const scanPayload = {
      student_id: studentId,
      event_id: selectedEvent,
      session_type: sessionType,
      scan_time: captured.toISOString(),
      scanned_by: currentUserId,
      auth_user_id: uid,
      org_id: currentOrgId,
    }

    processingRef.current = true
    setBusy(true)
    try {
      if (navigator.onLine && !paused()) {
        const response = await Promise.resolve(supabase.rpc('record_scan', {
          p_student_id: studentId, p_event_id: selectedEvent, p_session_type: sessionType,
        })).catch(() => null)
        if (response && !response.error && response.data?.status === 'ok') {
          const res = response.data
          void loadRecent(selectedEvent)
          void flashMsg('ok', `✔ ${res.student_name ?? studentId} — ${res.attendance_status} (${SESSION_LABELS[sessionType]})`)
          return true
        }
        if (response?.error && response.status > 0 && response.status < 500 && ![408, 429].includes(response.status)) {
          void flashMsg('err', response.error.message)
          return false
        }
      }
      const { duplicate } = await enqueueScan(scanPayload)
      await refreshPending()
      void flashMsg('ok', `${duplicate ? 'Already queued' : 'Queued'} ${studentId} for ${SESSION_LABELS[sessionType]}.`)
      return true
    } catch (err) {
      setEnqueueError(`Could not save scan. Retry: ${String(err)}`)
      setFlash({ kind: 'err', text: `${studentId} was not saved offline. Retry.` })
      return false
    } finally {
      processingRef.current = false
      setBusy(false)
    }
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
    <div className="scan-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', flexWrap: 'wrap', gap: 12, marginBottom: 10 }}>
        <h1>QR scanner</h1>
        <span
          className="badge badge-muted"
          style={{
            fontSize: 11,
            background: online ? '#d4edda' : '#fff3cd',
            color: online ? '#155724' : '#7a5a00',
            border: `1px solid ${online ? '#c3e6cb' : '#ffe69c'}`,
          }}
        >
          ● Network: {online ? 'Online' : 'Offline'}
        </span>
      </div>

      <div className="scan-mode">
        <button type="button" role="switch" aria-checked={offlineMode} aria-label="Offline Mode"
          aria-describedby="scan-mode-help" className="btn btn-secondary" disabled={busy}
          onClick={() => {
            try { toggle(); setModeError('') }
            catch { setModeError('Cannot save the switch setting. Check browser storage permissions.') }
          }}>
          Offline Mode: {offlineMode ? 'ON' : 'OFF'}
        </button>
        <span id="scan-mode-help" role="status">
          {offlineMode ? 'Saving scans on this device. Automatic sync paused. Use Review & Sync → Replay now to upload.'
            : online ? 'New scans go directly to the server. Use Replay now for any saved scans.'
            : 'No connection. Scans will queue and sync when this scanner reconnects.'}
        </span>
        {modeError && <span role="alert">{modeError}</span>}
      </div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '10px 12px',
          marginBottom: 12,
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <span style={{ fontWeight: 700, color: 'var(--maroon)', fontSize: 13 }}>Offline queue</span>
        <span className="small muted">{profile?.student_id} · Org #{currentOrgId} · This browser only</span>
        <span className="badge badge-muted">{pendingCount ?? '—'} queued</span>
        {needsReviewCount > 0 && (
          <span
            className="badge badge-muted"
            style={{ background: '#fff3cd', color: '#7a5a00', borderColor: '#ffe69c' }}
            title="Scans that need retry or review"
          >
            ⚠ {needsReviewCount} need action
          </span>
        )}
        <span className="small muted" role="status" aria-live="polite">
          {pendingCount === null ? readError || 'Reading queue…' : pendingCount === 0
            ? online
              ? 'No local scans pending'
              : 'Offline — no pending scans'
            : online
              ? `${pendingCount} scan(s) pending sync`
              : `${pendingCount} scan(s) saved offline`}
        </span>
        {enqueueError && (
          <span className="small muted" style={{ color: '#b3261e' }} title={enqueueError}>
            ⚠ {enqueueError}
          </span>
        )}
        <div style={{ flex: 1 }} />
        <Link className="btn btn-sm btn-ghost" to="/offline"><RefreshCw /> Review &amp; sync</Link>
      </div>

      <div className="scan-card">
        <div className="scan-controls">
          <div className="form-group">
            <label htmlFor="scan-event">Select Event</label>
            <select
              id="scan-event"
              disabled={scannerRunning || busy}
              className="form-control"
              value={selectedEvent}
              onChange={(e) => void pickEvent(e.target.value)}
            >
              <option value="">-- Select Event --</option>
              {selectedEvent && !events.some(e => e.event_id === selectedEvent) && (
                <option value={selectedEvent}>{selectedEvent} {savedDate} (saved event)</option>
              )}
              {events.map((ev) => (
                <option key={ev.event_id} value={ev.event_id}>
                  {ev.event_name} - {ev.event_date} PHT
                </option>
              ))}
            </select>
            {!selectedEvent && <p className="small muted">Choose an event before scanning. Completed and cancelled events are hidden.</p>}
          </div>
          <div className="form-group">
            <label htmlFor="scan-session-type">Session Type</label>
            <select
              id="scan-session-type"
              disabled={scannerRunning || busy}
              className="form-control"
              value={sessionType}
              onChange={(e) => setSessionType(e.target.value)}
            >
              {SESSION_TYPES.map((s) => (
                <option key={s} value={s}>
                  {SESSION_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="scanner-container">
          <div id="qr-scanner" />
          <div
            className={`scan-result ${flash ? (flash.kind === 'ok' ? 'success' : 'error') : ''}`}
            role="status"
            aria-live="polite"
          >
            {flash?.text ?? ''}
          </div>
        </div>

        <div className="scan-actions">
          <button className="btn btn-primary" type="button" onClick={() => void startScanner()} disabled={scannerRunning}>
            <Camera /> {scannerRunning ? 'Scanning…' : 'Start scanning'}
          </button>
          <button className="btn btn-secondary" type="button" onClick={() => void stopScanner()} disabled={!scannerRunning}>
            <Square /> Stop
          </button>
        </div>

        <div className="manual-entry">
          <h3>Manual entry</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!/^\d{7}$/.test(manualId)) {
                await flashMsg('err', 'Manual entry must be a 7-digit student ID.')
                return
              }
              if (await performScan(manualId)) setManualId('')
            }}
          >
            <div className="form-row">
              <div className="form-group">
                <input
                  type="text"
                  id="manualStudentId"
                  value={manualId}
                  onChange={(e) => setManualId(e.target.value.replace(/\D/g, '').slice(0, 7))}
                  placeholder="Student ID (7 digits)"
                  required
                  pattern="\d{7}"
                />
              </div>
              <div className="form-group">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? '…' : 'Record'}
                </button>
              </div>
            </div>
            <p className="small muted" style={{ marginTop: 6 }}>
              Manual entry follows the same Offline Mode setting as the camera.
            </p>
          </form>
        </div>
      </div>

      <div className="recent-scans">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
          <h2>Scan history</h2>
          <span className="small muted">Recording as {profile?.student_id}</span>
        </div>
        <div className="scan-list">
          {recent.length === 0 ? (
            <p className="empty-state">No scans recorded for this event yet.</p>
          ) : (
            recent.map((r) => (
              <div className="scan-item" key={r.id}>
                <div>
                  <div className="student-name">{r.student_name || r.student_id}</div>
                  <div className="scan-details">
                    {r.section || ''} • {SESSION_LABELS[r.session_type] ?? r.session_type} •{' '}
                    {manilaTimestamp(r.scan_time)}
                  </div>
                </div>
                <span className={`scan-status ${(r.status ?? 'present').toLowerCase()}`}>{r.status}</span>
              </div>
            ))
          )}
        </div>
      </div>

      <div style={{ marginTop: 14, background: 'var(--gold-soft)', border: '1px solid var(--gold-border)', borderRadius: 12, padding: '12px 14px' }}>
        <p className="small" style={{ margin: 0, fontWeight: 700, color: 'var(--maroon)' }}>Offline guarantee</p>
        <p className="small muted" style={{ margin: '4px 0 0' }}>
          Sign in and select an event online first. Keep this tab open while offline. Saved scans retain their original capture time. Review the queue on the{' '}
          <Link to="/offline">Offline page</Link>.
        </p>
      </div>
    </div>
  )
}
