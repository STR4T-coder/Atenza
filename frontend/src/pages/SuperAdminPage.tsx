import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { isSuperAdmin } from '../lib/types'
import { card, cardTitle, btnPrimary, btn, flash, flashError, flashSuccess, table, tableWrap, tableRow, thMuted, muted, pageTitle, input, fieldLabel, formRow } from '../lib/ui'
import { supabase } from '../lib/supabase'

interface Org {
  id: number
  name: string
  slug: string
  is_active: boolean
  members: number
  events: number
}

interface Member {
  user_id: number
  is_admin: boolean
  status: string
  users?: { student_id: string; first_name: string; last_name: string; is_active: number } | null
}

export default function SuperAdminPage() {
  const { profile } = useAuth()
  const superAdmin = isSuperAdmin(profile)

  const [orgs, setOrgs] = useState<Org[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')

  const [manageId, setManageId] = useState<number | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [memberSid, setMemberSid] = useState('')
  const [memberAdmin, setMemberAdmin] = useState(false)

  const loadOrgs = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('list_organizations')
    if (e) setError(e.message)
    else setOrgs((data ?? []) as Org[])
    setLoading(false)
  }, [])

  const loadMembers = useCallback(async (orgId: number) => {
    const { data, error: e } = await supabase
      .from('memberships')
      .select('user_id, is_admin, status, users:users(student_id, first_name, last_name, is_active)')
      .eq('org_id', orgId)
      .eq('status', 'active')
    if (e) setError(e.message)
    else setMembers((data ?? []) as unknown as Member[])
  }, [])

  useEffect(() => {
    if (superAdmin) void loadOrgs()
  }, [superAdmin, loadOrgs])

  useEffect(() => {
    if (manageId != null) void loadMembers(manageId)
  }, [manageId, loadMembers])

  if (!superAdmin) {
    return (
      <div className={card}>
        <h2 className={cardTitle}>Super admin only</h2>
        <p className={muted}>This console is restricted to platform super admins.</p>
      </div>
    )
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault()
    setError(null); setNotice(null)
    const { error: err } = await supabase.rpc('create_organization', { p_name: name, p_slug: slug || null })
    if (err) setError(err.message)
    else { setNotice('Organization created.'); setName(''); setSlug(''); await loadOrgs() }
  }

  async function toggleActive(o: Org) {
    const { error: err } = await supabase.rpc('set_organization_active', { p_org_id: o.id, p_active: !o.is_active })
    if (err) setError(err.message)
    else await loadOrgs()
  }

  async function addMember(e: React.FormEvent) {
    e.preventDefault()
    if (manageId == null) return
    setError(null); setNotice(null)
    const { error: err } = await supabase.rpc('add_org_member', { p_org_id: manageId, p_student_id: memberSid, p_is_admin: memberAdmin })
    if (err) setError(err.message)
    else { setNotice('Member added.'); setMemberSid(''); setMemberAdmin(false); await loadMembers(manageId) }
  }

  async function removeMember(userId: number) {
    if (manageId == null) return
    const { error: err } = await supabase.rpc('remove_org_member', { p_org_id: manageId, p_user_id: userId })
    if (err) setError(err.message)
    else await loadMembers(manageId)
  }

  async function setAdmin(userId: number, val: boolean) {
    if (manageId == null) return
    const { error: err } = await supabase.rpc('set_membership_admin', { p_org_id: manageId, p_user_id: userId, p_is_admin: val })
    if (err) setError(err.message)
    else await loadMembers(manageId)
  }

  const managed = orgs.find((o) => o.id === manageId) ?? null

  return (
    <>
      <h1 className={pageTitle}>Super Admin — Organizations</h1>
      {error && <div className={`${flash} ${flashError}`} role="alert">{error}</div>}
      {notice && <div className={`${flash} ${flashSuccess}`} role="status" aria-live="polite">{notice}</div>}

      <div className={`${card} mb-4`}>
        <h2 className={cardTitle}>Create organization</h2>
        <form className="flex flex-wrap gap-3 items-end" onSubmit={createOrg}>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="org-name">Name</label>
            <input id="org-name" className={input} value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="org-slug">Slug (optional)</label>
            <input id="org-slug" className={input} value={slug} onChange={(e) => setSlug(e.target.value)} />
          </div>
          <button className={btnPrimary} type="submit">Create</button>
        </form>
      </div>

      <div className={card}>
        <h2 className={cardTitle}>All organizations</h2>
        {loading && <p className={muted}>Loading…</p>}
        <div className={tableWrap}>
          <table className={table}>
            <thead>
              <tr className={tableRow}>
                <th scope="col" className={thMuted}>ID</th>
                <th scope="col" className={thMuted}>Name</th>
                <th scope="col" className={thMuted}>Slug</th>
                <th scope="col" className={thMuted}>Members</th>
                <th scope="col" className={thMuted}>Events</th>
                <th scope="col" className={thMuted}>Status</th>
                <th scope="col" className={thMuted}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orgs.map((o) => (
                <tr key={o.id} className={tableRow}>
                  <td>{o.id}</td>
                  <td>{o.name}</td>
                  <td>{o.slug}</td>
                  <td>{o.members}</td>
                  <td>{o.events}</td>
                  <td>{o.is_active ? 'Active' : 'Inactive'}</td>
                  <td className="flex gap-2">
                    <button className={btn} type="button" onClick={() => setManageId(o.id)}>Manage</button>
                    <button className={btn} type="button" onClick={() => void toggleActive(o)}>
                      {o.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {managed && (
        <div className={`${card} mt-4`}>
          <h2 className={cardTitle}>Manage: {managed.name}</h2>
          <form className="flex flex-wrap gap-3 items-end mb-4" onSubmit={addMember}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="member-sid">Student ID</label>
              <input id="member-sid" className={input} value={memberSid} onChange={(e) => setMemberSid(e.target.value)} required />
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={memberAdmin} onChange={(e) => setMemberAdmin(e.target.checked)} />
              <span className={muted}>Org admin</span>
            </label>
            <button className={btnPrimary} type="submit">Add member</button>
            <button className={btn} type="button" onClick={() => setManageId(null)}>Close</button>
          </form>

          <div className={tableWrap}>
            <table className={table}>
              <thead>
                <tr className={tableRow}>
                  <th scope="col" className={thMuted}>Student ID</th>
                  <th scope="col" className={thMuted}>Name</th>
                  <th scope="col" className={thMuted}>Admin</th>
                  <th scope="col" className={thMuted}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id} className={tableRow}>
                    <td>{m.users?.student_id}</td>
                    <td>{m.users?.first_name} {m.users?.last_name}</td>
                    <td>{m.is_admin ? 'Yes' : 'No'}</td>
                    <td className="flex gap-2">
                      <button className={btn} type="button" onClick={() => void setAdmin(m.user_id, !m.is_admin)}>
                        {m.is_admin ? 'Demote' : 'Promote'}
                      </button>
                      <button className={btn} type="button" onClick={() => void removeMember(m.user_id)}>Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
