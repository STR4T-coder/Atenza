import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import Modal from '../components/Modal'
import SemesterTools from '../components/SemesterTools'
import { apiConfigured, apiRequest } from '../lib/api'
import { supabase } from '../lib/supabase'
import { Activity, CalendarDays, ChartNoAxesCombined, FileDown, FileUp, Megaphone, ShieldCheck, UserRoundCog, Users } from 'lucide-react'
import type { AttendanceEvent, OfficerRole, UserProfile } from '../lib/types'
import { ALL_OFFICER_ROLES, YEAR_LEVELS } from '../lib/types'

type View = 'overview' | 'officers'

interface RecordSet {
  users: UserProfile[]
  roles: OfficerRole[]
  events: AttendanceEvent[]
}

const YEAR_ORDER: Record<string, number> = {
  '1st Year': 1,
  '2nd Year': 2,
  '3rd Year': 3,
  '4th Year': 4,
}

function loadRecords(): Promise<RecordSet> {
  return Promise.all([
    supabase.from('users').select('id,student_id,first_name,last_name,middle_initial,section,year_level,is_active,is_admin,is_verified,email,created_at,email_verification_token').order('id', { ascending: true }),
    supabase.from('officer_roles').select('*'),
    supabase.from('events').select('*').order('event_date', { ascending: false }),
  ]).then(([usersRes, rolesRes, eventsRes]) => ({
    users: (usersRes.data ?? []) as UserProfile[],
    roles: (rolesRes.data ?? []) as OfficerRole[],
    events: (eventsRes.data ?? []) as AttendanceEvent[],
  }))
}

function sortUsers(a: UserProfile, b: UserProfile) {
  return (
    (YEAR_ORDER[a.year_level] ?? 9) - (YEAR_ORDER[b.year_level] ?? 9) ||
    (a.section ?? '').localeCompare(b.section ?? '') ||
    (a.last_name ?? '').localeCompare(b.last_name ?? '') ||
    (a.first_name ?? '').localeCompare(b.first_name ?? '')
  )
}

function initials(u: UserProfile) {
  return `${u.first_name?.[0] ?? ''}${u.last_name?.[0] ?? ''}`.toUpperCase()
}

function statusLabel(u: UserProfile) {
  if (u.is_active !== 1) return { cls: 'status-inactive', text: 'Inactive' }
  return { cls: 'status-active', text: 'Active' }
}

export default function AdminPage({ initialTab = 'overview' }: { initialTab?: View } = {}) {
  const view: View = initialTab === 'officers' ? 'officers' : 'overview'
  const { profile } = useAuth()
  const [records, setRecords] = useState<RecordSet | null>(null)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const refresh = useCallback(async () => {
    setRecords(await loadRecords())
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const flashMsg = useCallback((kind: 'ok' | 'err', text: string) => {
    if (!text) return
    setFlash({ kind, text })
    window.setTimeout(() => setFlash((f) => (f?.text === text ? null : f)), 4200)
  }, [])

  async function run(fn: () => Promise<string | null>, success?: string) {
    const err = await fn()
    if (err) flashMsg('err', err)
    else {
      if (success) flashMsg('ok', success)
      await refresh()
    }
  }

  async function verifyUser(u: UserProfile) {
    await run(async () => {
      const { error } = await supabase.rpc('verify_user', { p_user_id: u.id })
      return error ? `Verify failed: ${error.message}` : null
    }, `${u.student_id} verified.`)
  }

  async function toggleActive(u: UserProfile) {
    await run(async () => {
      const { error } = await supabase.rpc('set_user_active', {
        p_user_id: u.id,
        p_active: u.is_active !== 1,
      })
      return error ? `Update failed: ${error.message}` : null
    }, `${u.student_id} ${u.is_active === 1 ? 'disabled' : 'enabled'}.`)
  }

  async function deleteOne(u: UserProfile): Promise<string | null> {
    if (apiConfigured) {
      try {
        const result = await apiRequest<{ ok: boolean; authDeleted: boolean; warning?: string }>(
          `/api/admin/users/${u.id}/delete`,
          { method: 'POST' }
        )
        if (result.warning) flashMsg('err', result.warning)
        return null
      } catch (error) {
        return `Delete failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
    const { error } = await supabase.rpc('delete_user_local', { p_user_id: u.id })
    return error ? `Delete failed: ${error.message}` : null
  }

  async function deleteUser(u: UserProfile) {
    const ok = window.confirm(
      `Delete ${u.last_name}, ${u.first_name} (${u.student_id})?\nThis also removes their attendance, summary, notifications and officer roles.` +
        (apiConfigured ? '\nTheir Supabase Auth login is deleted too.' : '')
    )
    if (!ok) return
    await run(async () => deleteOne(u), `${u.student_id} deleted.`)
  }

  async function deleteMany(usersToDelete: UserProfile[]) {
    if (usersToDelete.length === 0) return
    const ok = window.confirm(
      `Delete ${usersToDelete.length} selected user(s)?\nThis removes their roles, attendance and account — cannot be undone.`
    )
    if (!ok) return
    const errors: string[] = []
    for (const u of usersToDelete) {
      const err = await deleteOne(u)
      if (err) errors.push(err)
    }
    await refresh()
    if (errors.length > 0) flashMsg('err', errors[0])
    else flashMsg('ok', `${usersToDelete.length} member account(s) deleted.`)
  }

  async function deleteAllRoles() {
    const ok = window.confirm(
      'Delete ALL officer role assignments?\nMembers keep their accounts — every officer role is removed. This cannot be undone.'
    )
    if (!ok) return
    await run(async () => {
      const { error } = await supabase.rpc('delete_all_roles')
      return error ? `Delete all roles failed: ${error.message}` : null
    }, 'All officer roles removed.')
  }

  async function deleteAllMembers() {
    const ok = window.confirm(
      'Delete ALL member accounts?\nThis removes every non-admin user with their roles, attendance, summaries and notifications — admin accounts are kept. Cannot be undone.'
    )
    if (!ok) return
    const phrase = window.prompt('This cannot be undone. Type DELETE ALL to confirm:')
    if (phrase === null) return
    if (phrase.trim().toUpperCase() !== 'DELETE ALL') {
      flashMsg('err', 'Confirmation phrase did not match — nothing was deleted.')
      return
    }
    await run(async () => {
      const { error } = await supabase.rpc('delete_all_members')
      return error ? `Delete all members failed: ${error.message}` : null
    }, 'All member accounts deleted.')
  }

  async function assignOfficer(u: UserProfile, role: string) {
    await run(async () => {
      const { error } = await supabase.rpc('assign_officer', {
        p_student_id: u.student_id,
        p_role: role,
      })
      return error ? `Assign failed: ${error.message}` : null
    }, `${role} assigned to ${u.student_id}.`)
  }

  async function removeOfficer(u: UserProfile, role: string) {
    await run(async () => {
      const { error } = await supabase.rpc('remove_officer', {
        p_user_id: u.id,
        p_role: role,
      })
      return error ? `Remove failed: ${error.message}` : null
    }, `${role} removed from ${u.student_id}.`)
  }

  const rolesByUser = useMemo(() => {
    const map = new Map<number, string[]>()
    for (const r of records?.roles ?? []) {
      if (r.is_active !== 1) continue
      const list = map.get(r.user_id) ?? []
      list.push(r.role)
      map.set(r.user_id, list)
    }
    return map
  }, [records])

  const body = !records ? (
    <div className="loading-page" role="status">Loading admin panel…</div>
  ) : view === 'officers' ? (
    <AdminOfficers
      records={records}
      rolesByUser={rolesByUser}
      onAssign={assignOfficer}
      onRemove={removeOfficer}
      onDelete={deleteUser}
      onDeleteAllRoles={deleteAllRoles}
      onDeleteAllMembers={deleteAllMembers}
    />
  ) : (
    <AdminOverview
      records={records}
      rolesByUser={rolesByUser}
      onVerify={verifyUser}
      onToggle={toggleActive}
      onDelete={deleteUser}
      onDeleteMany={deleteMany}
      onFlash={flashMsg}
      signedInAs={profile?.student_id ?? ''}
    />
  )

  return (
    <>
      {flash?.text && (
        <div
          role={flash.kind === 'ok' ? 'status' : 'alert'}
          className={`flash-message ${flash.kind === 'ok' ? 'flash-success' : 'flash-danger'}`}
        >
          {flash.text}
        </div>
      )}
      {body}
    </>
  )
}

/* ============================ Overview ==================================== */

function AdminOverview({
  records,
  rolesByUser,
  onVerify,
  onToggle,
  onDelete,
  onDeleteMany,
  onFlash,
  signedInAs,
}: {
  records: RecordSet
  rolesByUser: Map<number, string[]>
  onVerify: (u: UserProfile) => Promise<void>
  onToggle: (u: UserProfile) => Promise<void>
  onDelete: (u: UserProfile) => Promise<void>
  onDeleteMany: (users: UserProfile[]) => Promise<void>
  onFlash: (kind: 'ok' | 'err', text: string) => void
  signedInAs: string
}) {
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('')
  const [section, setSection] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())

  const stats = useMemo(() => {
    const officerIds = new Set(
      records.roles.filter((r) => r.is_active === 1).map((r) => r.user_id)
    )
    return {
      total_users: records.users.length,
      total_officers: officerIds.size,
      total_admins: records.users.filter((u) => u.is_admin === 1).length,
      upcoming_events: records.events.filter((e) => e.status === 'upcoming').length,
      active_events: records.events.filter((e) => e.status === 'active').length,
    }
  }, [records])

  const sections = useMemo(() => {
    const set = new Set<string>()
    for (const u of records.users) if (u.section) set.add(u.section)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [records.users])

  const unverified = useMemo(
    () =>
      records.users
        .filter((u) => u.is_active === 1 && u.is_verified !== 1)
        .slice(0, 25),
    [records.users]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return records.users
      .filter((u) => {
        if (year && u.year_level !== year) return false
        if (section && u.section !== section) return false
        if (!q) return true
        return `${u.student_id} ${u.last_name} ${u.first_name} ${u.section}`
          .toLowerCase()
          .includes(q)
      })
      .sort(sortUsers)
  }, [records.users, query, year, section])

  const selectable = filtered.filter((u) => u.is_admin !== 1)
  const allSelected = selectable.length > 0 && selectable.every((u) => selected.has(u.id))

  function toggleSelect(id: number) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelected((prev) => {
      if (allSelected) {
        const next = new Set(prev)
        for (const u of selectable) next.delete(u.id)
        return next
      }
      const next = new Set(prev)
      for (const u of selectable) next.add(u.id)
      return next
    })
  }

  const selectedUsers = filtered.filter((u) => selected.has(u.id))

  function googleSync() {
    void exportSheetCsv()
  }

  async function exportSheetCsv() {
    const { data, error } = await supabase
      .from('attendance')
      .select('student_name, section, event_id, session_type, scan_time, status')
      .order('student_name', { ascending: true })
    if (error) {
      onFlash('err', `Google Sheets export failed: ${error.message}`)
      return
    }
    const rows = (data ?? []) as Array<{
      student_name: string | null
      section: string | null
      event_id: string
      session_type: string | null
      scan_time: string | null
      status: string | null
    }>
    const cell = (value: string | null) => `"${(value ?? '').replace(/"/g, '""')}"`
    const lines = ['Date,Timestamp,Name,Section,Event,Session,Status']
    for (const r of rows) {
      const dt = r.scan_time ?? ''
      const date = dt.slice(0, 10)
      const time = dt.slice(11, 19)
      lines.push(
        [date, time, r.student_name, r.section, r.event_id, r.session_type, r.status]
          .map(cell)
          .join(',')
      )
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'digits-attendance-sheet.csv'
    a.click()
    URL.revokeObjectURL(url)
    onFlash('ok', `${rows.length} attendance row(s) exported as CSV — paste into Google Sheets.`)
  }

  return (
    <div className="admin-container">
      <section className="admin-header">
        <div style={{ flex: 1, minWidth: 240 }}>
          <div className="kicker">Administration</div>
          <h1>Admin panel</h1>
          <p className="welcome-sub">
            System overview &amp; controls {signedInAs ? `— signed in as ${signedInAs}` : ''}
          </p>
        </div>
        <div className="header-actions">
          <Link to="/archive" className="btn btn-ghost">Archive</Link>
          <Link to="/admin/officers" className="btn btn-ghost">Manage officers</Link>
          <Link to="/offline" className="btn btn-ghost">Scan Reviews</Link>
          <Link to="/officer" className="btn btn-primary">＋ Create Event</Link>
        </div>
      </section>

      <section aria-label="Admin statistics">
        <div className="admin-stats">
          <div className="admin-stat-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <div className="stat-icon"><Users /></div>
              <div>
                <div className="admin-stat-number">{stats.total_users}</div>
                <div className="admin-stat-label">Total Users</div>
              </div>
            </div>
          </div>
          <div className="admin-stat-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <div className="stat-icon"><UserRoundCog /></div>
              <div>
                <div className="admin-stat-number">{stats.total_officers}</div>
                <div className="admin-stat-label">Officers</div>
              </div>
            </div>
          </div>
          <div className="admin-stat-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <div className="stat-icon"><ShieldCheck /></div>
              <div>
                <div className="admin-stat-number">{stats.total_admins}</div>
                <div className="admin-stat-label">Admins</div>
              </div>
            </div>
          </div>
          <div className="admin-stat-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <div className="stat-icon"><CalendarDays /></div>
              <div>
                <div className="admin-stat-number">{stats.upcoming_events}</div>
                <div className="admin-stat-label">Upcoming Events</div>
              </div>
            </div>
          </div>
          <div className="admin-stat-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
              <div className="stat-icon"><Activity /></div>
              <div>
                <div className="admin-stat-number">{stats.active_events}</div>
                <div className="admin-stat-label">Active Events</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="admin-quick-links" aria-label="Admin tools">
        <div className="section-header">
          <h2 className="section-title">Admin tools</h2>
          <span className="small muted">Quick access</span>
        </div>
        <div className="quick-link-grid">
          <Link to="/admin/officers" className="quick-link">
            <span className="quick-icon"><UserRoundCog /></span>
            <span>Manage Officers</span>
            <span className="small muted">Assign &amp; remove roles</span>
          </Link>
          <Link to="/bulk-import" className="quick-link">
            <span className="quick-icon"><FileUp /></span>
            <span>Bulk Import</span>
            <span className="small muted">CSV roster upload</span>
          </Link>
          <Link to="/announcements" className="quick-link">
            <span className="quick-icon"><Megaphone /></span>
            <span>Announcements</span>
            <span className="small muted">Push &amp; notify</span>
          </Link>
          <Link to="/analytics" className="quick-link">
            <span className="quick-icon"><ChartNoAxesCombined /></span>
            <span>Analytics</span>
            <span className="small muted">Trends &amp; insights</span>
          </Link>
          <a href="#google-sync" className="quick-link" onClick={(e) => { e.preventDefault(); googleSync() }}>
            <span className="quick-icon"><FileDown /></span>
            <span>Google Sync</span>
            <span className="small muted">Export reports</span>
          </a>
        </div>
      </section>

      {import.meta.env.VITE_FINANCE_FOUNDATIONS === 'true' && <SemesterTools users={records.users} />}

      {unverified.length > 0 && (
        <section className="admin-section" aria-label="Pending email verification">
          <div className="section-header">
            <h2>Pending email verification</h2>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge badge-warning">{unverified.length} to verify</span>
            </div>
          </div>
          <p className="small muted" style={{ marginBottom: 8 }}>
            Approve an account to skip email proof, or copy the legacy verification link when one is on file.
          </p>
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Registered</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {unverified.map((u) => (
                  <tr key={u.id}>
                    <td><strong style={{ color: 'var(--maroon-900)' }}>{u.student_id}</strong></td>
                    <td>{u.last_name}, {u.first_name}</td>
                    <td className="small muted">{u.email || '—'}</td>
                    <td className="small">{(u.created_at ?? '').slice(0, 10)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {u.email_verification_token && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            title="Copy verification link"
                            onClick={() => {
                              const link = `${window.location.origin}/login`
                              void navigator.clipboard?.writeText(link)
                              onFlash('ok', 'Verification link copied to clipboard.')
                            }}
                          >
                            🔗 Copy Link
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => void onVerify(u)}
                        >
                          ✅ Verify Now
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="admin-section admin-users-panel" aria-label="Recent users">
        <div className="section-header">
          <h2>Recent users</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="badge badge-muted">{filtered.length} shown</span>
            <span className="small muted">sorted by Year Level → Section → Name</span>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              style={{ marginLeft: 8 }}
              onClick={() => void onDeleteMany(selectedUsers)}
              disabled={selectedUsers.length === 0}
            >
              🗑 Delete Selected ({selectedUsers.length})
            </button>
            <Link to="/admin/officers" className="btn btn-sm btn-ghost" style={{ marginLeft: 8 }}>
              Manage All →
            </Link>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <input
            type="text"
            aria-label="Search users"
            placeholder="🔍 Search ID / name / section…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1, minWidth: 200 }}
          />
          <select aria-label="Filter by year level" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {YEAR_LEVELS.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <select aria-label="Filter by section" value={section} onChange={(e) => setSection(e.target.value)}>
            <option value="">All sections</option>
            {sections.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">👥</div>
            <p><strong>No users yet</strong><br />Recent registrations will appear here.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all users"
                      checked={allSelected}
                      onChange={toggleAll}
                    />
                  </th>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Section</th>
                  <th>Year Level</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => {
                  const userRoles = rolesByUser.get(u.id) ?? []
                  const status = statusLabel(u)
                  return (
                    <tr key={u.id}>
                      <td>
                        {u.is_admin !== 1 && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${u.student_id}`}
                            checked={selected.has(u.id)}
                            onChange={() => toggleSelect(u.id)}
                          />
                        )}
                      </td>
                      <td><strong style={{ color: 'var(--maroon-900)' }}>{u.student_id}</strong></td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: '50%',
                              background: 'var(--maroon-soft)',
                              color: 'var(--maroon)',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 800,
                              fontSize: 11,
                              border: '1px solid rgba(128, 0, 32, 0.12)',
                              flexShrink: 0,
                            }}
                          >
                            {initials(u)}
                          </span>
                          <span>{u.last_name}, {u.first_name}</span>
                        </div>
                      </td>
                      <td><span className="session-pill">{u.section}</span></td>
                      <td>
                        <span className="badge badge-muted" style={{ textTransform: 'none', letterSpacing: 0 }}>
                          {u.year_level}
                        </span>
                      </td>
                      <td>
                        {userRoles.length > 0 ? (
                          <span className="role-badges">
                            {userRoles.map((role) => (
                              <span key={role} className="role-badge">{role}</span>
                            ))}
                          </span>
                        ) : u.is_admin === 1 ? (
                          <span className="badge badge-admin">Admin</span>
                        ) : (
                          <span className="badge badge-student">Student</span>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge ${status.cls}`}>{status.text}</span>
                        {u.is_active === 1 && u.is_verified !== 1 && (
                          <span className="status-badge status-inactive" style={{ marginLeft: 4 }}>Unverified</span>
                        )}
                      </td>
                      <td>
                        {u.is_admin !== 1 ? (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {u.is_verified !== 1 && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                title="Approve account (skips email confirmation)"
                                onClick={() => void onVerify(u)}
                              >
                                ✅ Approve
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ color: '#7a1a1a', borderColor: '#f5c6cb' }}
                              title={u.is_active === 1 ? 'Disable account' : 'Enable account'}
                              onClick={() => void onToggle(u)}
                            >
                              {u.is_active === 1 ? 'Disable' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              style={{ color: '#7a1a1a', borderColor: '#f5c6cb' }}
                              title="Delete user"
                              onClick={() => void onDelete(u)}
                            >
                              🗑 Delete
                            </button>
                          </div>
                        ) : (
                          <span className="small muted">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 8 }}>
          Accounts without a Supabase login (pre-imported profiles) are still listed and can be claimed on registration.
        </p>
      </section>
    </div>
  )
}

/* ============================ Officers ==================================== */

function AdminOfficers({
  records,
  rolesByUser,
  onAssign,
  onRemove,
  onDelete,
  onDeleteAllRoles,
  onDeleteAllMembers,
}: {
  records: RecordSet
  rolesByUser: Map<number, string[]>
  onAssign: (u: UserProfile, role: string) => Promise<void>
  onRemove: (u: UserProfile, role: string) => Promise<void>
  onDelete: (u: UserProfile) => Promise<void>
  onDeleteAllRoles: () => Promise<void>
  onDeleteAllMembers: () => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('all')
  const [modalUser, setModalUser] = useState<UserProfile | null>(null)
  const [modalCurrentRole, setModalCurrentRole] = useState('')
  const [modalRole, setModalRole] = useState('')

  const officers = useMemo(
    () =>
      records.users
        .filter((u) => u.is_admin !== 1)
        .sort((a, b) =>
          (YEAR_ORDER[a.year_level] ?? 9) - (YEAR_ORDER[b.year_level] ?? 9) ||
          (a.section ?? '').localeCompare(b.section ?? '') ||
          (a.last_name ?? '').localeCompare(b.last_name ?? '')
        ),
    [records.users]
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return officers.filter((u) => {
      if (year !== 'all' && u.year_level !== year) return false
      if (!q) return true
      return `${u.last_name} ${u.first_name} ${u.student_id}`.toLowerCase().includes(q)
    })
  }, [officers, query, year])

  function openAssign(u: UserProfile) {
    const current = (rolesByUser.get(u.id) ?? [])[0] ?? ''
    setModalUser(u)
    setModalCurrentRole(current)
    setModalRole('')
  }

  function closeModal() {
    setModalUser(null)
    setModalCurrentRole('')
    setModalRole('')
  }

  async function submitAssign() {
    if (!modalUser || !modalRole) return
    const target = modalUser
    const role = modalRole
    closeModal()
    await onAssign(target, role)
  }

  return (
    <div className="admin-container">
      <div className="admin-header">
        <div>
          <div className="kicker">Administration</div>
          <h1>Manage officers</h1>
          <p className="welcome-sub">Assign and remove officer roles</p>
        </div>
        <div className="admin-header-actions">
          <button type="button" className="btn btn-danger btn-danger-lg" onClick={() => void onDeleteAllRoles()} title="Remove every officer role assignment">
            🗑 Delete All Roles
          </button>
          <button type="button" className="btn btn-danger btn-danger-lg" onClick={() => void onDeleteAllMembers()} title="Delete every non-admin member account, roles, attendance and summaries">
            🗑 Delete All Members
          </button>
          <Link to="/admin" className="btn btn-secondary">← Back to Admin Panel</Link>
        </div>
      </div>

      <div className="admin-section admin-users-panel">
        <div className="section-header">
          <h2>All Users</h2>
          <div className="section-actions">
            <input
              type="text"
              aria-label="Search users"
              placeholder="🔍 Search users..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="year-tabs" role="tablist" aria-label="Filter by year level" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {['all', ...YEAR_LEVELS].map((y) => (
            <button
              key={y}
              type="button"
              role="tab"
              aria-selected={year === y}
              className={`year-tab ${year === y ? 'active' : ''}`}
              onClick={() => setYear(y)}
            >
              {y === 'all' ? 'All' : y}
            </button>
          ))}
          <span className="small muted" style={{ marginLeft: 'auto', alignSelf: 'center' }}>
            {visible.length} shown{year !== 'all' ? ` • ${year}` : ''}
          </span>
        </div>

        <div className="table-responsive">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Student ID</th>
                <th>Name</th>
                <th>Section</th>
                <th>Year</th>
                <th>Current Roles</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => {
                const myRoles = rolesByUser.get(u.id) ?? []
                const currentRole = myRoles[0] ?? ''
                return (
                  <tr key={u.id}>
                    <td><strong>{u.student_id}</strong></td>
                    <td>{u.last_name}, {u.first_name}</td>
                    <td>{u.section}</td>
                    <td>{u.year_level}</td>
                    <td>
                      {myRoles.length > 0 ? (
                        <span className="role-badges">
                          {myRoles.map((role) => (
                            <span key={role} className="role-badge">{role}</span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted">No roles</span>
                      )}
                    </td>
                    <td>
                      {u.is_active === 1 ? (
                        <span className="status-badge status-active">Active</span>
                      ) : (
                        <span className="status-badge status-inactive">Inactive</span>
                      )}
                    </td>
                    <td>
                      <div className="action-buttons">
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => openAssign(u)}>
                          {currentRole ? 'Change Role' : 'Assign Role'}
                        </button>
                        {currentRole && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => void onRemove(u, currentRole)}>
                            Remove Role
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ color: 'var(--maroon)', borderColor: 'rgba(128,0,32,.22)' }}
                          title="Delete user — removes attendance & roles"
                          onClick={() => void onDelete(u)}
                        >
                          🗑 Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)' }}>No users found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalUser && (
        <Modal titleId="roleModalTitle" dismiss={closeModal}>
          <div className="modal-content">
            <div className="modal-head">
              <h2 id="roleModalTitle">{modalCurrentRole ? 'Change officer role' : 'Assign officer role'}</h2>
              <button type="button" className="close" aria-label="Close" onClick={closeModal}>×</button>
            </div>
            <div className="modal-body">
              <p><strong>User:</strong> {modalUser.last_name}, {modalUser.first_name}</p>
              <p><strong>Student ID:</strong> {modalUser.student_id}</p>
              {modalCurrentRole && (
                <p className="small muted">Current role: {modalCurrentRole}</p>
              )}
              <div className="form-group">
                <label htmlFor="roleSelect">Select Role</label>
                <select
                  id="roleSelect"
                  className="form-control"
                  value={modalRole}
                  onChange={(e) => setModalRole(e.target.value)}
                >
                  <option value="">-- Select Role --</option>
                  {ALL_OFFICER_ROLES.map((role) => (
                    <option key={role} value={role}>{role}</option>
                  ))}
                </select>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-primary" onClick={() => void submitAssign()} disabled={!modalRole}>
                  Assign Role
                </button>
                <button type="button" className="btn btn-secondary" onClick={closeModal}>Cancel</button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
