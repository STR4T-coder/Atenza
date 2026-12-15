import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Html5Qrcode } from 'html5-qrcode'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { SESSION_TYPES, isAdmin, type AttendanceEvent, type AttendanceRecord } from '../lib/types'
import { createCameraFilter } from '../lib/qr'
import ScanResult, { type ScanFeedback } from '../components/ScanResult'
import { Camera, RefreshCw, Square } from 'lucide-react'
import { manilaDate, manilaTimestamp } from '../lib/attendanceDate'
import { useScanSync } from '../context/ScanSync'
import type { ScannerIdentity } from '../lib/scannerIdentity'
import { enqueueScan, listPendingScans, uploadScan } from '../lib/offline'


const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM Time-in',
  am_out: 'AM Time-out',
  pm_in: 'PM Time-in',
  pm_out: 'PM Time-out',
}

export default function ScanPage() {
  const { scanner } = useAuth()
  return scanner && <Scanner key={`${scanner.auth_user_id}:${scanner.org_id}:${scanner.id}`} owner={scanner} />
}

function Scanner({ owner }: { owner: ScannerIdentity }) {
  const { profile, profileUnavailable, refreshProfile } = useAuth()
  const { auth_user_id: uid, id: currentUserId, org_id: currentOrgId } = owner
  const { online, canSend, autoPaused: paused, toggle, offlineMode, onResult, revision, message: syncMessage } = useScanSync()
  const [events, setEvents] = useState<AttendanceEvent[]>([])
  const [selectedEvent, setSelectedEvent] = useState<string>('')
  const [savedDate, setSavedDate] = useState('')
  const eventDate = events.find(event => event.event_id === selectedEvent)?.event_date ?? savedDate
  const [sessionType, setSessionType] = useState<string>('am_in')
  const [scannerRunning, setScannerRunning] = useState(false)
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)
  const [historyError, setHistoryError] = useState('')
  const [eventError, setEventError] = useState('')
  const [manualId, setManualId] = useState('')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<Pick<AttendanceRecord, 'id' | 'student_id' | 'student_name' | 'section' | 'session_type' | 'scan_time' | 'status'>[]>([])
  const [pendingCount, setPendingCount] = useState<number | null>(null)
  const [readError, setReadError] = useState('')
  const [needsReviewCount, setNeedsReviewCount] = useState(0)
  const [enqueueError, setEnqueueError] = useState<string | null>(null)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const processingRef = useRef(false)

  const officerLabel = profile?.student_id ?? `Officer #${currentUserId}`
  const [modeError, setModeError] = useState('')
  const selectionKey = `digits-scan-selected-event:${import.meta.env.VITE_SUPABASE_URL}:${currentOrgId}:${currentUserId}:${uid}`

  async function refreshPending() {
    try {
      const pending = await listPendingScans(currentUserId, currentOrgId, uid)
      setPendingCount(pending.filter(s => s.status === 'queued' || s.status === 'retryable').length)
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
    window.addEventListener('focus', refreshPending)
    return () => window.removeEventListener('focus', refreshPending)
  }, [revision])

  useEffect(() => {
    onResult.current = (id, outcome) => {
      setFeedback(last => last?.id === id ? { ...outcome, id, detail: last.detail } : last)
    }
    return () => { onResult.current = null }
  }, [onResult])

  useEffect(() => {
    if (canSend && selectedEvent) void loadRecent(selectedEvent)
  }, [canSend, selectedEvent, revision])

  useEffect(() => {
    try {
      const saved = localStorage.getItem(selectionKey)
      if (saved) {
        setSelectedEvent(saved)
        setSavedDate(localStorage.getItem(`${selectionKey}:${saved}:date`) ?? '')
        const session = localStorage.getItem(`${selectionKey}:session`)
        if (SESSION_TYPES.some(type => type === session) && session) setSessionType(session)
      }
    } catch { setEnqueueError('Cannot restore your event. Select it online.') }
    return () => { void stopScanner() }
  }, [selectionKey])

  useEffect(() => {
    if (!canSend) return
    let active = true
    supabase
      .from('events')
      .select('*')
      .eq('org_id', currentOrgId)
      .not('status', 'in', '(completed,cancelled)')
      .order('event_date', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setEventError(`Cannot load events. Reconnect and reload. ${error.message}`)
          return
        }
        setEventError('')
        setEvents(data ?? [])
        const selected = data?.find(e => e.event_id === selectedEvent)
        if (selectedEvent && !selected) {
          void stopScanner()
          void pickEvent('')
          setEventError('The saved event is no longer available. Choose another event.')
        } else if (selected) {
          setSavedDate(selected.event_date)
          try { localStorage.setItem(`${selectionKey}:${selectedEvent}:date`, selected.event_date) }
          catch { setEnqueueError('Cannot save the event date. Keep this tab open.') }
        }
      })
    return () => { active = false }
  }, [canSend, currentOrgId, selectedEvent, selectionKey])

  async function pickEvent(eventId: string) {
    setFeedback(null)
    setHistoryError('')
    setSelectedEvent(eventId)
    const date = events.find(event => event.event_id === eventId)?.event_date ?? ''
    setSavedDate(date)
    try {
      if (date) localStorage.setItem(`${selectionKey}:${eventId}:date`, date)
      localStorage.setItem(selectionKey, eventId)
      localStorage.setItem(`${selectionKey}:session`, sessionType)
    } catch {
      setEnqueueError('Cannot save event selection. Keep this tab open.')
    }
    setRecent([])
  }

  async function loadRecent(eventId: string) {
    try {
      let query = supabase
        .from('attendance')
        .select('id,student_id,student_name,section,session_type,scan_time,status')
        .eq('org_id', currentOrgId)
        .eq('event_id', eventId)
      if (profile && !isAdmin(profile)) query = query.eq('scanned_by', profile.id)
      const { data, error } = await query
        .order('scan_time', { ascending: false })
        .limit(20)
      if (error) throw error
      setHistoryError('')
      setRecent(data ?? [])
    } catch {
      setHistoryError('Scan history could not refresh. Check your connection.')
    }
  }

  async function performScan(studentId: string): Promise<boolean> {
    if (processingRef.current) return false
    setEnqueueError(null)
    if (!selectedEvent || !currentUserId || !currentOrgId) {
      setFeedback({ status: 'failed', detail: 'Select an event first.' })
      return false
    }
    const captured = new Date()
    const today = manilaDate(captured)
    if (eventDate !== today) {
      setFeedback({ status: 'failed', detail: eventDate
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
    const detail = `${studentId} · ${SESSION_LABELS[sessionType]}`
    let savedId: string | undefined
    try {
      const capture = await enqueueScan(scanPayload)
      if (capture.duplicate) {
        setFeedback({ status: 'alreadyQueued', detail, id: capture.id })
        return true
      }
      savedId = capture.row.id
      const ticket = { id: savedId, detail }
      if (!navigator.onLine || paused()) {
        setFeedback({ ...ticket, status: 'queued' })
        return true
      }
      setFeedback({ ...ticket, status: 'sending' })
      const result = await uploadScan(supabase, capture.row, paused)
      setFeedback(result ? { ...ticket, ...result } : { ...ticket, status: 'queued' })
      if (result?.status === 'synced' || result?.status === 'duplicate') void loadRecent(selectedEvent)
      return result?.status !== 'rejected'
    } catch (err) {
      if (savedId) {
        setFeedback({ id: savedId, status: 'uncertain', detail: `${detail}. Check Review & sync before rescanning.` })
        return true
      }
      setEnqueueError(`Could not save scan. Retry: ${String(err)}`)
      setFeedback({ status: 'failed', detail: `${detail}. Check device storage and try again.` })
      return false
    } finally {
      void refreshPending()
      processingRef.current = false
      setBusy(false)
    }
  }

  const captureRef = useRef(performScan)
  useLayoutEffect(() => { captureRef.current = performScan })

  async function startScanner() {
    if (scannerRef.current || !selectedEvent) return
    const scanner = new Html5Qrcode('qr-scanner')
    const filter = createCameraFilter()
    scannerRef.current = scanner
    setScannerRunning(true)
    setFeedback(null)
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        text => {
          if (scannerRef.current !== scanner) return
          const payload = filter(text, processingRef.current)
          if (payload === undefined) return
          if (!payload) setFeedback({ status: 'failed', detail: 'Use an attendance QR code.' })
          else if (payload.eventId !== selectedEvent) setFeedback({ status: 'failed', detail: 'Show the QR code for the selected event.' })
          else void captureRef.current(payload.studentId)
        },
        () => {}
      )
      if (scannerRef.current !== scanner && scanner.isScanning) await scanner.stop()
    } catch {
      if (scannerRef.current !== scanner) return
      setFeedback({ status: 'unavailable', detail: 'Allow camera access or enter a student ID below.' })
      setScannerRunning(false)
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
            : canSend ? 'Scans save on this device first, then upload.'
            : 'Saving locally. Sync resumes after your officer account is verified online.'}
        </span>
        {online && profileUnavailable && <button type="button" className="btn btn-secondary" onClick={() => void refreshProfile()}>Retry verification</button>}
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
        <span className="small muted">{officerLabel} · Org #{currentOrgId} · This browser only</span>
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
              ? 'No scans waiting to upload'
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
        <span role="status" className="small muted">{syncMessage}</span>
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
            {eventError && <p role="alert">{eventError}</p>}
            {!selectedEvent && <p className="small muted">Choose an event before scanning. Completed and cancelled events are hidden.</p>}
          </div>
          <div className="form-group">
            <label htmlFor="scan-session-type">Session Type</label>
            <select
              id="scan-session-type"
              disabled={scannerRunning || busy}
              className="form-control"
              value={sessionType}
              onChange={e => {
                setSessionType(e.target.value)
                setFeedback(null)
                try { localStorage.setItem(`${selectionKey}:session`, e.target.value) }
                catch { setEnqueueError('Cannot save session type. Check it after reloading.') }
              }}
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
          <ScanResult feedback={feedback ?? (scannerRunning
            ? { status: 'ready', detail: 'Hold one QR code in the frame.' }
            : { status: 'idle', detail: selectedEvent ? 'Start scanning or enter a student ID.' : 'Choose an event first.' })} />
        </div>

        <div className="scan-actions">
          <button className="btn btn-primary" type="button" onClick={() => void startScanner()} disabled={!selectedEvent || scannerRunning || busy}>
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
                setFeedback({ status: 'failed', detail: 'Enter a 7-digit student ID.' })
                return
              }
              if (await performScan(manualId)) setManualId('')
            }}
          >
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="manualStudentId">Student ID (7 digits)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  id="manualStudentId"
                  value={manualId}
                  onChange={(e) => setManualId(e.target.value.replace(/\D/g, '').slice(0, 7))}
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
          <span className="small muted">Recording as {officerLabel}</span>
        </div>
        <div className="scan-list">
          {historyError && <p role="status">{historyError}</p>}
          {!historyError && recent.length === 0 ? (
            <p className="empty-state">{canSend ? 'No scans recorded for this event yet.' : 'Reconnect to see recorded attendance. Local scans are in Review & sync.'}</p>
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
          Sign in and select an event online first. Use the same account and browser to resume. Saved scans retain their original capture time. Review the queue on the{' '}
          <Link to="/offline">Offline page</Link>.
        </p>
      </div>
    </div>
  )
}
