import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiConfigured, apiRequest } from '../lib/api'
import { supabase } from '../lib/supabase'
import type { OfficerRole, UserProfile } from '../lib/types'
import { ALL_OFFICER_ROLES, YEAR_LEVELS } from '../lib/types'
import { parseCsv } from '../lib/csv'
import {
  btn as btnBox,
  btnPrimary,
  cardCentered,
  flash as flashBox,
  flashError,
  flashSuccess,
  muted,
  pageTitle,
  table,
  tableRow,
  tableWrap,
  thMuted,
} from '../lib/ui'

type Tab = 'users' | 'officers' | 'import'

const ROLE_LABELS: Record<string, string> = {
  President: 'President',
  'Vice President': 'Vice President',
  Secretary: 'Secretary',
  'Deputy Secretary': 'Deputy Secretary',
  Treasurer: 'Treasurer',
  'Deputy Treasurer': 'Deputy Treasurer',
  Auditor: 'Auditor',
  'Deputy Auditor': 'Deputy Auditor',
  PIO: 'PIO',
  'Deputy PIO': 'Deputy PIO',
  'Year Representative': 'Year Rep',
  'Class Representative': 'Class Rep',
}

interface RecordSet {
  users: UserProfile[]
  roles: OfficerRole[]
}

function loadRecords(): Promise<RecordSet> {
  return Promise.all([
    supabase.from('users').select('*').order('id', { ascending: true }),
    supabase.from('officer_roles').select('*'),
  ]).then(([usersRes, rolesRes]) => ({
    users: (usersRes.data ?? []) as UserProfile[],
    roles: (rolesRes.data ?? []) as OfficerRole[],
  }))
}

export default function AdminPage({ initialTab = 'users' }: { initialTab?: Tab } = {}) {
  const { profile } = useAuth()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [records, setRecords] = useState<RecordSet | null>(null)
  const [flash, setFlash] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    void refresh()
  }, [])

  async function refresh() {
    setRecords(await loadRecords())
  }

  async function flashMsg(kind: 'ok' | 'err', text: string) {
    if (!text) return
    setFlash({ kind, text })
    await new Promise((r) => setTimeout(r, 2200))
    setFlash((f) => (f?.text === text ? null : f))
  }

  async function run(fn: () => Promise<string | null>) {
    const err = await fn()
    if (err) await flashMsg('err', err)
    else await refresh()
  }

  async function verifyUser(u: UserProfile) {
    await run(async () => {
      const { error } = await supabase.rpc('verify_user', { p_user_id: u.id })
      return error ? `Verify failed: ${error.message}` : null
    })
  }

  async function toggleActive(u: UserProfile) {
    await run(async () => {
      const { error } = await supabase.rpc('set_user_active', {
        p_user_id: u.id,
        p_active: u.is_active !== 1,
      })
      return error ? `Update failed: ${error.message}` : null
    })
  }

  async function deleteUser(u: UserProfile) {
    const ok = window.confirm(
      `Delete ${u.last_name}, ${u.first_name} (${u.student_id})?\nThis also removes their attendance, summary, notifications and officer roles.` +
        (apiConfigured ? '\nTheir Supabase Auth login is deleted too.' : '')
    )
    if (!ok) return
    await run(async () => {
      if (apiConfigured) {
        try {
          const result = await apiRequest<{ ok: boolean; authDeleted: boolean; warning?: string }>(
            `/api/admin/users/${u.id}/delete`,
            { method: 'POST' }
          )
          if (result.warning) await flashMsg('err', result.warning)
          return null
        } catch (error) {
          return `Delete failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      }
      const { error } = await supabase.rpc('delete_user_local', { p_user_id: u.id })
      return error ? `Delete failed: ${error.message}` : null
    })
  }

  async function deleteAllRoles() {
    const ok = window.confirm(
      'Delete ALL officer role assignments?\nMembers keep their accounts — every officer role is removed. This cannot be undone.'
    )
    if (!ok) return
    await run(async () => {
      const { data, error } = await supabase.rpc('delete_all_roles')
      if (error) return `Delete all roles failed: ${error.message}`
      await flashMsg('ok', `Removed ${data ?? 0} role assignment(s).`)
      return null
    })
  }

  async function deleteAllMembers() {
    const ok = window.confirm(
      'Delete ALL member accounts?\nThis removes every non-admin user with their roles, attendance, summaries and notifications — admin accounts are kept. Cannot be undone.'
    )
    if (!ok) return
    const phrase = window.prompt('This cannot be undone. Type DELETE ALL to confirm:')
    if (phrase === null) return
    if (phrase.trim().toUpperCase() !== 'DELETE ALL') {
      await flashMsg('err', 'Confirmation phrase did not match — nothing was deleted.')
      return
    }
    await run(async () => {
      const { data, error } = await supabase.rpc('delete_all_members')
      if (error) return `Delete all members failed: ${error.message}`
      await flashMsg('ok', `Deleted ${data ?? 0} member account(s).`)
      return null
    })
  }

  async function assignOfficer(u: UserProfile, role: string) {
    await run(async () => {
      const { error } = await supabase.rpc('assign_officer', {
        p_student_id: u.student_id,
        p_role: role,
      })
      return error ? `Assign failed: ${error.message}` : null
    })
  }

  async function removeOfficer(u: UserProfile, role: string) {
    await run(async () => {
      const { error } = await supabase.rpc('remove_officer', {
        p_user_id: u.id,
        p_role: role,
      })
      return error ? `Remove failed: ${error.message}` : null
    })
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

  // Render body
  let body: React.ReactNode = null
  if (!records) {
    body = <span className="spinner" />
  } else if (tab === 'users') {
    body = <UsersTab records={records} onVerify={verifyUser} onToggle={toggleActive} onDelete={deleteUser} />
  } else if (tab === 'officers') {
    body = (
      <OfficersTab
        records={records}
        rolesByUser={rolesByUser}
        onAssign={assignOfficer}
        onRemove={removeOfficer}
      />
    )
  } else {
    body = <ImportTab onDone={() => refresh()} />
  }

  return (
    <div>
      <h2 className={`${pageTitle} mb-4`}>Admin</h2>
      <p className={muted}>Signed in as {profile?.student_id}</p>
      {flash && flash.text && (
        <div role={flash.kind === 'ok' ? 'status' : 'alert'} className={flash.kind === 'ok' ? `${flashBox} ${flashSuccess}` : `${flashBox} ${flashError}`}>
          {flash.text}
        </div>
      )}
      <div className="mb-4 flex gap-2">
        {/* Section switch: the active section used to be conveyed by the button
            fill alone, so assistive tech could not tell which section was
            showing (WCAG 4.1.2). `aria-pressed` exposes it; the buttons stay
            direct children of the row so the flex layout is unchanged. */}
        {(
          [
            ['users', 'Users'],
            ['officers', 'Officers'],
            ['import', 'Bulk import'],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            className={tab === t ? btnPrimary : btnBox}
            type="button"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
        <button
          className={`${btnBox} ml-auto bg-[#b91c1c] text-white`}
          type="button"
          onClick={() => void deleteAllRoles()}
          title="Remove every officer role assignment"
        >
          Delete All Roles
        </button>
        <button
          className={`${btnBox} bg-[#b91c1c] text-white`}
          type="button"
          onClick={() => void deleteAllMembers()}
          title="Delete every non-admin member account"
        >
          Delete All Members
        </button>
      </div>
      {body}
    </div>
  )
}

function UsersTab({
  records,
  onVerify,
  onToggle,
  onDelete,
}: {
  records: RecordSet
  onVerify: (u: UserProfile) => Promise<void>
  onToggle: (u: UserProfile) => Promise<void>
  onDelete: (u: UserProfile) => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'disabled'>('all')
  // Year -> section drill-down, persisted in the URL so a specific block
  // (e.g. ?year=1st+Year&section=AI12) can be shared/bookmarked.
  const [params, setParams] = useSearchParams()
  const year = params.get('year') ?? ''
  const section = params.get('section') ?? ''

  function setDrill(nextYear: string, nextSection: string) {
    const next = new URLSearchParams(params)
    if (nextYear) next.set('year', nextYear)
    else next.delete('year')
    if (nextSection) next.set('section', nextSection)
    else next.delete('section')
    setParams(next, { replace: true })
  }

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return records.users.filter((u) => {
      if (q && !`${u.student_id} ${u.last_name} ${u.first_name} ${u.section}`.toLowerCase().includes(q)) {
        return false
      }
      if (year && u.year_level !== year) return false
      if (section && u.section !== section) return false
      if (filter === 'pending' && u.is_verified === 1) return false
      if (filter === 'active' && (u.is_active !== 1 || u.is_admin === 1)) return false
      if (filter === 'disabled' && u.is_active !== 0) return false
      return true
    })
  }, [records.users, query, filter, year, section])

  // Per-section counts for the selected year, so admins can size a block at a
  // glance before drilling in. Reflects the status filter, not the section pick.
  const sectionCounts = useMemo(() => {
    if (!year) return []
    const counts = new Map<string, number>()
    for (const u of records.users) {
      if (u.year_level !== year) continue
      if (filter === 'pending' && u.is_verified === 1) continue
      if (filter === 'active' && (u.is_active !== 1 || u.is_admin === 1)) continue
      if (filter === 'disabled' && u.is_active !== 0) continue
      counts.set(u.section, (counts.get(u.section) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [records.users, year, filter])

  const yearCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const u of records.users) {
      if (filter === 'pending' && u.is_verified === 1) continue
      if (filter === 'active' && (u.is_active !== 1 || u.is_admin === 1)) continue
      if (filter === 'disabled' && u.is_active !== 0) continue
      const key = u.year_level || '—'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [records.users, filter])

  return (
    <div>
      {/* `.tab-row` / `.tab` / `.tab-active` never had any CSS — these render as
          native buttons, unchanged by the migration. */}
      {/* These are exclusive filters over one list, not tabs over multiple
          panels, so they are plain toggle buttons with `aria-pressed` inside a
          named group. `role="tab"` falsely promised arrow-key navigation and a
          tabpanel that never existed (WCAG 4.1.2). */}
      <div role="group" aria-label="Filter by year level" className="mb-2">
        <button
          type="button"
          aria-pressed={!year}
          onClick={() => setDrill('', '')}
        >
          All years ({records.users.length})
        </button>
        {YEAR_LEVELS.map((y) => (
          <button
            key={y}
            type="button"
            aria-pressed={year === y}
            onClick={() => setDrill(y, '')}
          >
            {y} ({yearCounts.get(y) ?? 0})
          </button>
        ))}
      </div>
      {year && (
        <div className="mb-2">
          <label className={muted} htmlFor="admin-section-filter">Section — {year}</label>{' '}
          <select
            id="admin-section-filter"
            value={section}
            onChange={(e) => setDrill(year, e.target.value)}
          >
            <option value="">All sections ({sectionCounts.reduce((n, [, c]) => n + c, 0)})</option>
            {sectionCounts.map(([sec, count]) => (
              <option key={sec} value={sec}>
                {sec || 'No section'} ({count})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="mb-2 flex items-center gap-2">
        <input
          aria-label="Search students"
          placeholder="Search ID / name / section…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-[320px] flex-1"
        />
        <select
          aria-label="Filter by verification status"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          <option value="all">All</option>
          <option value="pending">Unverified</option>
          <option value="active">Students</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <p className={muted}>No matching users.</p>
      ) : (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={thMuted}>ID</th>
                <th scope="col" className={thMuted}>Name</th>
                <th scope="col" className={thMuted}>Section</th>
                <th scope="col" className={thMuted}>Status</th>
                <th scope="col" className={thMuted}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className={tableRow}>
                  <td>{u.student_id}</td>
                  <td>
                    {u.last_name}, {u.first_name}
                    {u.is_admin === 1 ? ' (admin)' : ''}
                    {u.auth_user_id ? '' : ' *'}
                  </td>
                  <td>{u.section}</td>
                  <td>
                    {/* `.pill` never had any CSS — only the inline colour applied. */}
                    {u.is_active !== 1 ? (
                      <span className="text-[#FF6347]">disabled</span>
                    ) : u.is_verified !== 1 ? (
                      <span className="text-[#FFA500]">unverified</span>
                    ) : (
                      <span className="text-[#7CFC00]">active</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    {u.is_verified !== 1 && (
                      <>
                        <button className={btnBox} type="button" onClick={() => void onVerify(u)}>
                          Verify
                        </button>{' '}
                      </>
                    )}
                    <button className={btnBox} type="button" onClick={() => void onToggle(u)}>
                      {u.is_active === 1 ? 'Disable' : 'Enable'}
                    </button>{' '}
                    {u.is_admin !== 1 && (
                      <button className={btnBox} type="button" onClick={() => void onDelete(u)}>
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={muted}>
        <span className={muted}>*</span> no Supabase login linked (pre-imported profile).
      </p>
    </div>
  )
}

function OfficersTab({
  records,
  rolesByUser,
  onAssign,
  onRemove,
}: {
  records: RecordSet
  rolesByUser: Map<number, string[]>
  onAssign: (u: UserProfile, role: string) => Promise<void>
  onRemove: (u: UserProfile, role: string) => Promise<void>
}) {
  const [assignRole, setAssignRole] = useState<Record<number, string>>({})
  const nonAdmins = records.users.filter(
    (u) => u.is_admin !== 1 && u.is_active === 1
  ).sort((a, b) => {
    const ay = a.year_level ?? ''
    const by = b.year_level ?? ''
    return ay.localeCompare(by) || a.section.localeCompare(b.section) || a.last_name.localeCompare(b.last_name)
  })

  return (
    <div>
      {nonAdmins.length === 0 ? (
        <p className={muted}>No active non-admin users.</p>
      ) : (
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={thMuted}>Student</th>
                <th scope="col" className={thMuted}>Section</th>
                <th scope="col" className={thMuted}>Officer roles</th>
                <th scope="col" className={thMuted}>Assign</th>
              </tr>
            </thead>
            <tbody>
              {nonAdmins.map((u) => {
                const myRoles = rolesByUser.get(u.id) ?? []
                const currentRole = myRoles[0] ?? ''
                return (
                  <tr key={u.id} className={tableRow}>
                    <td>
                      {u.last_name}, {u.first_name} {`(${u.student_id})`}
                    </td>
                    <td>
                      {u.section} {u.year_level}
                    </td>
                    <td>
                      {!currentRole ? (
                        <span className={muted}>—</span>
                      ) : (
                        <span>{ROLE_LABELS[currentRole] ?? currentRole}</span>
                      )}
                    </td>
                    <td>
                      <div className="flex items-center gap-[.35rem]">
                        <select
                          aria-label={`Assign role to ${u.student_id}`}
                          value={assignRole[u.id] ?? ''}
                          onChange={(e) => setAssignRole((s) => ({ ...s, [u.id]: e.target.value }))}
                        >
                          <option value="">Choose role…</option>
                          {ALL_OFFICER_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                        <button
                          className={btnBox}
                          type="button"
                          disabled={!assignRole[u.id]}
                          onClick={() => void onAssign(u, assignRole[u.id])}
                        >
                          {currentRole ? 'Change role' : 'Assign role'}
                        </button>
                        {currentRole && (
                          <button
                            className={btnBox}
                            type="button"
                            onClick={() => void onRemove(u, currentRole)}
                          >
                            Remove role
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function ImportTab({ onDone }: { onDone: () => Promise<void> }) {
  const [csv, setCsv] = useState('')
  const [result, setResult] = useState<{ inserted: number; skipped: number; errors: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const TEMPLATE = [
    'student_id,last_name,first_name,section,year_level,gender,email,contact,date_of_birth',
    '2401001,Dela Cruz,Juan,AI11,1st Year,Male,juan.delacruz@example.com,09171234567,2008-03-15',
    '2401002,Santos,Maria,AI11,1st Year,Female,,09179876543,',
  ].join('\n')

  async function doImport() {
    setError(null)
    setResult(null)
    const rows = parseCsv(csv)
    if (rows.length === 0) {
      setError('No rows found. Paste the CSV below (with a header row).')
      return
    }
    setBusy(true)
    const { data, error } = await supabase.rpc('bulk_import_profiles', { p_rows: rows })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    const res = (data ?? { inserted: 0, skipped: 0, errors: [] }) as {
      inserted: number
      skipped: number
      errors: string[]
    }
    setResult(res)
    await onDone()
  }

  return (
    <div>
      <div className={cardCentered}>
        <h3>Import student profiles</h3>
        <p className={muted}>
          Paste CSV/XLSX-exported rows. Required columns:{' '}
          <strong>student_id, last_name, first_name, section, year_level, gender</strong>; optional:{' '}
          <em>email, contact, date_of_birth</em>. Student IDs must be 7 digits.
        </p>
        <textarea
          aria-label="Student profiles CSV"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          rows={8}
          className="w-full [font-family:monospace] text-[.85rem]"
          placeholder={TEMPLATE}
          spellCheck={false}
        />
        <div className="mt-2">
          <button className={btnPrimary} type="button" onClick={() => void doImport()} disabled={busy} aria-busy={busy} aria-label={busy ? 'Importing profiles' : undefined}>
            {busy ? <span className="spinner" /> : 'Import'}
          </button>
          <button className={`${btnBox} ml-2`} type="button" onClick={() => setCsv(TEMPLATE)}>
            Fill example
          </button>
        </div>
        {error && <div role="alert" className={`${flashBox} ${flashError} mt-3`}>{error}</div>}
        {result && (
          <div role="status" className={`${flashBox} ${flashSuccess} mt-3`}>
            Imported {result.inserted}, skipped {result.skipped}.
            {result.errors.length > 0 && (
              <ul className="mt-[.4rem] pl-[1.2rem]">
                {result.errors.slice(0, 10).map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <p className={`${muted} mt-4`}>
        Imported students get a profile now, and claim it when they self-register with their own
        email + password (the register form links the same student ID to their new login).
      </p>
    </div>
  )
}
