import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiConfigured, apiRequest } from '../lib/api'
import { isSuperAdmin } from '../lib/types'
import { supabase } from '../lib/supabase'

interface Org {
  id: number
  name: string
  slug: string
  is_active: boolean
}

interface Member {
  user_id: number
  is_admin: boolean
  status: string
  users?: {
    student_id: string
    first_name: string
    last_name: string
    section: string | null
    year_level: string | null
    is_active: number
  } | null
}

interface CreateAdminResult {
  ok: boolean
  student_id: string
  user_id: number
  email: string
}

export default function SuperAdminOrgPage() {
  const { orgId } = useParams()
  const id = Number(orgId)
  const { profile } = useAuth()
  const superAdmin = isSuperAdmin(profile)

  const [org, setOrg] = useState<Org | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [middleInitial, setMiddleInitial] = useState('')
  const [password, setPassword] = useState('')
  const [creatingAdmin, setCreatingAdmin] = useState(false)

  const [memberSid, setMemberSid] = useState('')
  const [memberAdmin, setMemberAdmin] = useState(false)
  const [addingMember, setAddingMember] = useState(false)

  const loadOrg = useCallback(async () => {
    if (!Number.isInteger(id) || id <= 0) return
    setLoading(true)
    setError(null)
    const [{ data: orgRow, error: orgErr }, { data: memberRows, error: memberErr }] = await Promise.all([
      supabase.from('organizations').select('id, name, slug, is_active').eq('id', id).maybeSingle(),
      supabase
        .from('memberships')
        .select('user_id, is_admin, status, users:users(student_id, first_name, last_name, section, year_level, is_active)')
        .eq('org_id', id)
        .order('user_id', { ascending: true }),
    ])
    if (orgErr) setError(orgErr.message)
    else setOrg((orgRow as Org) ?? null)
    if (memberErr) setError(memberErr.message)
    else setMembers((memberRows ?? []) as unknown as Member[])
    setLoading(false)
  }, [id])

  useEffect(() => {
    if (superAdmin) void loadOrg()
  }, [superAdmin, loadOrg])

  const activeMembers = useMemo(() => members.filter((m) => m.status === 'active'), [members])
  const adminCount = useMemo(
    () => activeMembers.filter((m) => m.is_admin).length,
    [activeMembers]
  )

  if (!superAdmin) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">🔒</div>
        <p><strong>Super admin only</strong><br />This console is restricted to platform super admins.</p>
      </div>
    )
  }

  if (!Number.isInteger(id) || id <= 0) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">🏢</div>
        <p><strong>Invalid organization</strong><br />Choose an organization from the console.</p>
        <Link to="/super-admin" className="btn btn-sm btn-primary">All Organizations</Link>
      </div>
    )
  }

  async function toggleActive() {
    if (!org) return
    setError(null)
    setNotice(null)
    const { error: err } = await supabase.rpc('set_organization_active', {
      p_org_id: org.id,
      p_active: !org.is_active,
    })
    if (err) setError(err.message)
    else {
      setNotice(`Organization ${org.is_active ? 'deactivated' : 'activated'}.`)
      await loadOrg()
    }
  }

  async function createOrgAdmin(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (!apiConfigured) {
      setError('Creating Auth logins requires the Hono API (VITE_API_BASE). Configure it to provision org admins.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    setCreatingAdmin(true)
    try {
      const result = await apiRequest<CreateAdminResult>(`/api/super-admin/orgs/${id}/admins`, {
        method: 'POST',
        body: JSON.stringify({
          first_name: firstName,
          last_name: lastName,
          middle_initial: middleInitial,
          password,
        }),
      })
      setNotice(`Org admin created. Login ID: ${result.student_id} — email ${result.email}`)
      setFirstName('')
      setLastName('')
      setMiddleInitial('')
      setPassword('')
      await loadOrg()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create org admin')
    } finally {
      setCreatingAdmin(false)
    }
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (!memberAdmin && adminCount === 0) {
      setError('This organization has no admin yet — create an org admin first.')
      return
    }
    setAddingMember(true)
    const { error: err } = await supabase.rpc('add_org_member', {
      p_org_id: id,
      p_student_id: memberSid.trim(),
      p_is_admin: memberAdmin,
    })
    setAddingMember(false)
    if (err) setError(err.message)
    else {
      setNotice(`${memberSid.trim()} added to the organization.`)
      setMemberSid('')
      setMemberAdmin(false)
      await loadOrg()
    }
  }

  async function setAdmin(member: Member) {
    setError(null)
    setNotice(null)
    const { error: err } = await supabase.rpc('set_membership_admin', {
      p_org_id: id,
      p_user_id: member.user_id,
      p_is_admin: !member.is_admin,
    })
    if (err) setError(err.message)
    else {
      setNotice(`${member.users?.student_id ?? member.user_id} ${member.is_admin ? 'demoted' : 'promoted'}.`)
      await loadOrg()
    }
  }

  async function removeMember(member: Member) {
    const sid = member.users?.student_id ?? String(member.user_id)
    if (!window.confirm(`Remove ${sid} from this organization?`)) return
    setError(null)
    setNotice(null)
    const { error: err } = await supabase.rpc('remove_org_member', {
      p_org_id: id,
      p_user_id: member.user_id,
    })
    if (err) setError(err.message)
    else {
      setNotice(`${sid} removed.`)
      await loadOrg()
    }
  }

  return (
    <div className="admin-container">
      <div className="admin-header">
        <div>
          <div className="kicker">Platform</div>
          <h1>🏢 {org?.name ?? 'Organization'} <span className="muted small">({org?.slug ?? id})</span></h1>
          <p className="welcome-sub">
            {org ? (
              <>
                {org.is_active ? (
                  <span className="status-badge status-active">Active</span>
                ) : (
                  <span className="status-badge status-inactive">Inactive</span>
                )}{' '}
                {activeMembers.length} active member(s) · {adminCount} admin(s)
              </>
            ) : (
              'Loading organization…'
            )}
          </p>
        </div>
        <div className="admin-header-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void toggleActive()} disabled={!org}>
            {org?.is_active ? 'Deactivate Organization' : 'Activate Organization'}
          </button>
          <Link to="/super-admin" className="btn btn-secondary">← All Organizations</Link>
        </div>
      </div>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
      {notice && <div className="flash-message flash-success" role="status" aria-live="polite">{notice}</div>}

      <div className="admin-section">
        <div className="section-header">
          <h2>Create Org Admin</h2>
        </div>
        <p className="text-muted">
          Professors/officers have no student ID — a login ID is assigned automatically (ADMIN002, ADMIN003, …).
          An org must have an admin before other members can be added.
        </p>
        <form className="prov-form" onSubmit={createOrgAdmin}>
          <div className="form-row">
            <label htmlFor="first_name">First name</label>
            <input id="first_name" type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
          <div className="form-row">
            <label htmlFor="last_name">Last name</label>
            <input id="last_name" type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <div className="form-row">
            <label htmlFor="middle_initial">M.I. <span className="muted small">(optional)</span></label>
            <input
              id="middle_initial"
              type="text"
              maxLength={1}
              style={{ minWidth: 60 }}
              value={middleInitial}
              onChange={(e) => setMiddleInitial(e.target.value.toUpperCase())}
            />
          </div>
          <div className="form-row">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={creatingAdmin}>
            {creatingAdmin ? 'Creating…' : 'Create Org Admin'}
          </button>
        </form>
        {!apiConfigured && (
          <p className="small muted" style={{ marginTop: 10 }}>
            Set <code>VITE_API_BASE</code> to the Hono Worker URL to enable Auth account creation.
          </p>
        )}
      </div>

      <div className="admin-section">
        <div className="section-header">
          <h2>Add Member</h2>
        </div>
        <form className="prov-form" onSubmit={addMember}>
          <div className="form-row">
            <label htmlFor="student_id">Student ID</label>
            <input
              id="student_id"
              type="text"
              required
              placeholder="7-digit ID or ADMINnnn"
              value={memberSid}
              onChange={(e) => setMemberSid(e.target.value)}
            />
          </div>
          <div className="form-row checkbox-row">
            <label>
              <input type="checkbox" checked={memberAdmin} onChange={(e) => setMemberAdmin(e.target.checked)} /> Org admin
            </label>
          </div>
          <button className="btn btn-primary" type="submit" disabled={addingMember}>
            {addingMember ? 'Adding…' : 'Add Member'}
          </button>
        </form>
      </div>

      <div className="admin-section">
        <div className="section-header">
          <h2>Members ({members.length})</h2>
          {loading && <span className="small muted">Loading…</span>}
        </div>
        {members.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">👥</div>
            <p><strong>No members yet</strong><br />Create an org admin or add an existing student.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Name</th>
                  <th>Section</th>
                  <th>Year</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id}>
                    <td><strong>{m.users?.student_id ?? m.user_id}</strong></td>
                    <td>
                      {m.users ? `${m.users.last_name}, ${m.users.first_name}` : '—'}
                    </td>
                    <td>{m.users?.section ?? '—'}</td>
                    <td>{m.users?.year_level ?? '—'}</td>
                    <td>
                      {m.is_admin ? (
                        <span className="role-badge">Org Admin</span>
                      ) : (
                        <span className="text-muted">Member</span>
                      )}
                    </td>
                    <td>
                      {m.status === 'active' ? (
                        <span className="status-badge status-active">Active</span>
                      ) : (
                        <span className="status-badge status-inactive">{m.status}</span>
                      )}
                    </td>
                    <td>
                      <div className="action-buttons">
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => void setAdmin(m)}>
                          {m.is_admin ? 'Demote' : 'Make Admin'}
                        </button>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => void removeMember(m)}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
