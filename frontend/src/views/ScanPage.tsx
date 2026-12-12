import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Html5Qrcode } from 'html5-qrcode'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { SESSION_TYPES, isAdmin, type AttendanceEvent, type AttendanceRecord } from '../lib/types'
import { parseQrPayload } from '../lib/qr'
import {
  countPendingScans,
  enqueueScan,
  flushPendingScans,
  listPendingScans,
  onNetworkChange,
  type PendingScan,
  type ScanStatus,
} from '../lib/offline'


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
  const [needsReviewCount, setNeedsReviewCount] = useState(0)
  const [enqueueError, setEnqueueError] = useState<string | null>(null)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const processingRef = useRef(false)

  const currentUserId = profile?.id ?? null
  const currentOrgId = profile?.org_id ?? null
  const SELECTED_EVENT_STORAGE_KEY = `digits-scan-selected-event:${import.meta.env.VITE_SUPABASE_URL}:${currentOrgId}:${currentUserId}`

  async function refreshPending() {
    const [total, pending] = await Promise.all([
      countPendingScans(currentOrgId),
      listPendingScans(currentOrgId),
    ])
    setPendingCount(total)
    setNeedsReviewCount(pending.filter((s) => s.status === 'needs_review' || s.status === 'retryable').length)
  }

  useEffect(() => {
    // Restore the officer's previously chosen event so they can keep scanning
    // offline after a reload without needing to re-pick it online.
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(SELECTED_EVENT_STORAGE_KEY) : null
    if (saved && !selectedEvent) setSelectedEvent(saved)
    void refreshPending()
    const unsub = onNetworkChange((online) => {
      if (online) {
        void flushPendingScans(supabase, currentUserId, currentOrgId)
          .then(async (res) => {
            await refreshPending()
            // Replayed scans just landed on the server — pull them into the
            // feed so they appear without a manual page refresh.
            if ((res.synced + res.duplicate + res.needs_review) > 0 && selectedEvent) {
              await loadRecent(selectedEvent)
            }
          })
          .catch(() => undefined)
      }
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEvent, currentUserId, currentOrgId])

  // Re-run the recent-feed load once the profile arrives so the
  // officer-scoped filter applies instead of briefly showing every scan.
  useEffect(() => {
    if (profile && selectedEvent) void loadRecent(selectedEvent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, selectedEvent])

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
          if (!selectedEvent) {
            setSelectedEvent(data[0].event_id)
          }
          void loadRecent(selectedEvent)
        }
      })
    return () => {
      void stopScanner()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pickEvent(eventId: string) {
    setSelectedEvent(eventId)
    try {
      typeof localStorage !== 'undefined' &&
        localStorage.setItem(SELECTED_EVENT_STORAGE_KEY, eventId)
    } catch {
      /* localStorage unavailable; event resets on reload */
    }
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
    setEnqueueError(null)
    if (!selectedEvent) {
      await flashMsg('err', 'Pick an event first.')
      return
    }
    const scanPayload = {
      student_id: studentId,
      event_id: selectedEvent,
      section: '', // section unknown at scan time; reviewer sees student_id + event
      session_type: sessionType,
      scan_time: new Date().toISOString(),
      scanned_by: currentUserId ?? 0,
      scanned_by_name: profile ? `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim() || profile.student_id : '',
      org_id: currentOrgId ?? 0,
    }

    if (!navigator.onLine) {
      try {
        const { duplicate } = await enqueueScan(scanPayload)
        await refreshPending()
        await flashMsg(
          'ok',
          duplicate
            ? `${studentId} already queued for ${SESSION_LABELS[sessionType]} (offline).`
            : `Queued ${studentId} for ${SESSION_LABELS[sessionType]} (offline).`
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        setEnqueueError(msg)
        await flashMsg('err', `Could not save scan offline: ${msg}`)
      }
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
        try {
          const { duplicate } = await enqueueScan(scanPayload)
          await refreshPending()
          await flashMsg(
            'ok',
            duplicate
              ? `${studentId} already queued for ${SESSION_LABELS[sessionType]} (reconnect to replay).`
              : `Queued ${studentId} for ${SESSION_LABELS[sessionType]} (reconnect to replay).`
          )
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          setEnqueueError(msg)
          await flashMsg('err', `Could not save scan offline: ${msg}`)
        }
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

  const online = typeof navigator === 'undefined' ? true : navigator.onLine

  return (
    <div className="scan-container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', flexWrap: 'wrap', gap: 12, marginBottom: 10 }}>
        <h1 style={{ margin: 0 }}>📷 QR Scanner</h1>
        <span
          className="badge badge-muted"
          style={{
            fontSize: 11,
            background: online ? '#d4edda' : '#fff3cd',
            color: online ? '#155724' : '#7a5a00',
            border: `1px solid ${online ? '#c3e6cb' : '#ffe69c'}`,
          }}
        >
          ● {online ? 'Online' : 'Offline'}
        </span>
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
        <span style={{ fontWeight: 700, color: 'var(--maroon)', fontSize: 13 }}>📴 Offline Queue</span>
        <span className="badge badge-muted">{pendingCount} queued</span>
        {needsReviewCount > 0 && (
          <span
            className="badge badge-muted"
            style={{ background: '#fff3cd', color: '#7a5a00', borderColor: '#ffe69c' }}
            title="Scans that need review (event closed or captured by another officer)"
          >
            ⚠ {needsReviewCount} need action
          </span>
        )}
        <span className="small muted" role="status" aria-live="polite">
          {pendingCount === 0
            ? online
              ? 'All scans synced'
              : 'Offline — no pending scans'
            : online
              ? `${pendingCount} scan(s) pending sync`
              : `${pendingCount} scan(s) saved offline`}
        </span>
        {enqueueError && (
          <span className="small muted" style={{ color: '#b3261e' }} title={enqueueError}>
            ⚠ Queue error
          </span>
        )}
        <div style={{ flex: 1 }} />
        <Link className="btn btn-sm btn-ghost" to="/offline">🔄 Review &amp; sync</Link>
      </div>

      <div className="scan-card">
        <div className="scan-controls">
          <div className="form-group">
            <label htmlFor="scan-event">Select Event</label>
            <select
              id="scan-event"
              className="form-control"
              value={selectedEvent}
              onChange={(e) => void pickEvent(e.target.value)}
            >
              <option value="">-- Select Event --</option>
              {events.map((ev) => (
                <option key={ev.event_id} value={ev.event_id}>
                  {ev.event_name} - {ev.event_date}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="scan-session-type">Session Type</label>
            <select
              id="scan-session-type"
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
            {scannerRunning ? '🔍 Scanning…' : '▶ Start Scanning'}
          </button>
          <button className="btn btn-secondary" type="button" onClick={() => void stopScanner()} disabled={!scannerRunning}>
            ⏹ Stop
          </button>
        </div>

        <div className="manual-entry">
          <h3>✏️ Manual Entry</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!/^\d{7}$/.test(manualId)) {
                await flashMsg('err', 'Manual entry must be a 7-digit student ID.')
                return
              }
              await performScan(manualId)
              setManualId('')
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
              Manual entry also queues offline and syncs later.
            </p>
          </form>
        </div>
      </div>

      <div className="recent-scans">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0 }}>📋 Scan History</h2>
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
                    {r.scan_time?.replace('T', ' ').slice(0, 16)}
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
          Scans queue in the browser (IndexedDB) when offline and replay automatically with their
          original timestamp once you reconnect. Review the queue on the{' '}
          <Link to="/offline">Offline page</Link>.
        </p>
      </div>
    </div>
  )
}
