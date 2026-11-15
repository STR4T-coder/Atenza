import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { AttendanceEvent, AttendanceRecord, AttendanceSummary } from '../lib/types'
import { canCreateEvents } from '../lib/types'
import { btn, card, flash, flashError, link, muted, pageTitle, table, tableRow, tableWrap, thMuted } from '../lib/ui'

interface StudentInfo {
  student_id: string
  last_name: string
  first_name: string
  section: string
}

const SESSION_LABELS: Record<string, string> = {
  am_in: 'AM in',
  am_out: 'AM out',
  pm_in: 'PM in',
  pm_out: 'PM out',
}

const STATUS_OPTIONS = ['upcoming', 'active', 'completed', 'cancelled']

export default function EventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>()
  const { profile, roles } = useAuth()
  const navigate = useNavigate()
  const canEditStatus = canCreateEvents(profile, roles)
  const [event, setEvent] = useState<AttendanceEvent | null>(null)
  const [records, setRecords] = useState<AttendanceRecord[] | null>(null)
  const [summaries, setSummaries] = useState<AttendanceSummary[] | null>(null)
  const [users, setUsers] = useState<StudentInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [savingStatus, setSavingStatus] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!eventId) return
    supabase
      .from('events')
      .select('*')
      .eq('event_id', eventId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setEvent(data)
      })

    supabase
      .from('attendance')
      .select('*')
      .eq('event_id', eventId)
      .order('scan_time', { ascending: true })
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setRecords(data ?? [])
      })

    supabase
      .from('attendance_summary')
      .select('*')
      .eq('event_id', eventId)
      .then(async ({ data, error }) => {
        if (error) {
          setError(error.message)
          return
        }
        setSummaries(data ?? [])
        const ids = (data ?? []).map((s) => s.student_id)
        if (ids.length > 0) {
          const { data: us } = await supabase
            .from('users')
            .select('student_id, last_name, first_name, section')
            .in('student_id', ids)
          setUsers(us ?? [])
        }
      })
  }, [eventId])

  const userByStudentId = useMemo(() => {
    const map = new Map<string, StudentInfo>()
    for (const u of users) map.set(u.student_id, u)
    return map
  }, [users])

  const nameOf = (studentId: string) => {
    const u = userByStudentId.get(studentId)
    return u ? `${u.last_name}, ${u.first_name}` : studentId
  }

  function exportCsv() {
    if (!summaries) return
    const rows = [
      ['Student ID', 'Name', 'Section', 'AM', 'AM in', 'AM out', 'PM', 'PM in', 'PM out', 'Overall'],
      ...summaries.map((s) => [
        s.student_id,
        nameOf(s.student_id),
        userByStudentId.get(s.student_id)?.section ?? '',
        s.am_status ?? '',
        s.am_time_in ?? '',
        s.am_time_out ?? '',
        s.pm_status ?? '',
        s.pm_time_in ?? '',
        s.pm_time_out ?? '',
        s.overall_status ?? '',
      ]),
    ]
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${eventId}_attendance.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function setStatus(status: string) {
    setSavingStatus(true)
    setError(null)
    const { error } = await supabase
      .from('events')
      .update({ status })
      .eq('event_id', eventId)
    setSavingStatus(false)
    if (error) setError(error.message)
    else setEvent((e) => (e ? { ...e, status } : e))
  }

  async function deleteEvent() {
    if (!eventId) return
    if (!window.confirm(`Permanently delete "${event?.event_name ?? eventId}" and ALL its attendance records?\n\nThis cannot be undone.`)) return
    setDeleting(true)
    setError(null)
    const { error } = await supabase.rpc('delete_event', { p_event_id: eventId })
    setDeleting(false)
    if (error) setError(error.message)
    else navigate('/events')
  }

  if (error) return <div role="alert" className={`${flash} ${flashError}`}>{error}</div>
  if (!event) return <span className="spinner" />

  const cutoffRows = [
    event.has_am_session && ['AM time-in', event.am_timein_start, event.am_timein_cutoff],
    event.has_am_session && ['AM time-out', event.am_timeout_start, event.am_timeout_cutoff],
    event.has_pm_session && ['PM time-in', event.pm_timein_start, event.pm_timein_cutoff],
    event.has_pm_session && ['PM time-out', event.pm_timeout_start, event.pm_timeout_cutoff],
  ].filter(Boolean) as [string, string | null, string | null][]

  return (
    <div>
      <Link to="/events" className={link}>&larr; Events</Link>
      <h2 className={`${pageTitle} mb-4`}>{event.event_name}</h2>
      <p className={muted}>
        {event.event_date} • {event.venue || 'TBA'}
        {canEditStatus ? (
          <span className="ml-4">
            <label className={muted} htmlFor="event-status">Status: </label>
            {/* not inside .form-row in the legacy markup, so it keeps the native select look */}
            <select
              id="event-status"
              value={event.status ?? 'upcoming'}
              disabled={savingStatus}
              onChange={(e) => void setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </span>
        ) : (
          <span>• {event.status ?? 'upcoming'}</span>
        )}
      </p>
      {event.description && <p className={muted}>{event.description}</p>}

      {canEditStatus && (
        /* legacy put `width: auto` inline, which beat the ≤760px
           `.btn { width: 100% }` rule — hence the `!` on `w-auto`. */
        <button
          className={`${btn} mb-4 w-auto! bg-[#b91c1c] text-white`}
          type="button"
          onClick={() => void deleteEvent()}
          disabled={deleting}
        >
          {deleting ? 'Deleting…' : 'Delete Event'}
        </button>
      )}

      <div className={`${card} my-4`}>
        <h3>Session windows</h3>
        {cutoffRows.length === 0 ? (
          <p className={muted}>No sessions configured for this event.</p>
        ) : (
          <div className={tableWrap}>
            <table className={table}>
              <thead>
                <tr>
                  <th scope="col" className={thMuted}>Session</th>
                  <th scope="col" className={thMuted}>Starts</th>
                  <th scope="col" className={thMuted}>Cutoff</th>
                </tr>
              </thead>
              <tbody>
                {cutoffRows.map(([label, start, cutoff]) => (
                  <tr key={label} className={tableRow}>
                    <td>{label}</td>
                    <td>{start}</td>
                    <td>{cutoff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h3 className="mb-2">Attendance summary ({summaries?.length ?? 0} students)</h3>
      {summaries === null ? (
        <span className="spinner" />
      ) : summaries.length === 0 ? (
        <p className={muted}>No attendance recorded yet.</p>
      ) : (
        <>
          <button className={`${btn} mb-2`} type="button" onClick={exportCsv}>
            Export CSV
          </button>
          <div className={tableWrap}>
            <table className={table}>
              <thead>
                <tr>
                  <th scope="col" className={thMuted}>Student</th>
                  <th scope="col" className={thMuted}>AM</th>
                  <th scope="col" className={thMuted}>PM</th>
                  <th scope="col" className={thMuted}>Overall</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={s.id} className={tableRow}>
                    <td>
                      {s.student_id} — {nameOf(s.student_id)}
                    </td>
                    <td>{s.am_status ?? '-'}</td>
                    <td>{s.pm_status ?? '-'}</td>
                    <td>
                      {s.overall_status === 'Present' && <span className="text-[#7CFC00]">Present</span>}
                      {s.overall_status === 'Late' && <span className="text-[#FFD700]">Late</span>}
                      {s.overall_status === 'Incomplete' && <span className="text-[#FFA500]">Incomplete</span>}
                      {s.overall_status === 'Absent' && <span className="text-[#FF6347]">Absent</span>}
                      {!s.overall_status && '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="mt-4 mb-2">Raw scans ({records?.length ?? 0})</h3>
      {records === null ? (
        <span className="spinner" />
      ) : records.length === 0 ? (
        <p className={muted}>No scans yet.</p>
      ) : (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={thMuted}>Time</th>
                <th scope="col" className={thMuted}>Student</th>
                <th scope="col" className={thMuted}>Session</th>
                <th scope="col" className={thMuted}>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} className={tableRow}>
                  <td>{r.scan_time?.replace('T', ' ').slice(0, 19)}</td>
                  <td>{r.student_name}</td>
                  <td>{SESSION_LABELS[r.session_type] ?? r.session_type}</td>
                  <td>{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
