import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { isSuperAdmin } from '../lib/types'
import { supabase } from '../lib/supabase'

interface Org {
  id: number
  name: string
  slug: string
  is_active: boolean
  members: number
  events: number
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

  const loadOrgs = useCallback(async () => {
    setLoading(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('list_organizations')
    if (e) setError(e.message)
    else setOrgs((data ?? []) as Org[])
    setLoading(false)
  }, [])

  useEffect(() => {
    if (superAdmin) void loadOrgs()
  }, [superAdmin, loadOrgs])

  if (!superAdmin) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">🔒</div>
        <p>
          <strong>Super admin only</strong>
          <br />
          This console is restricted to platform super admins.
        </p>
      </div>
    )
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const { error: err } = await supabase.rpc('create_organization', {
      p_name: name,
      p_slug: slug || null,
    })
    if (err) setError(err.message)
    else {
      setNotice('Organization created.')
      setName('')
      setSlug('')
      await loadOrgs()
    }
  }

  async function toggleActive(o: Org) {
    setError(null)
    setNotice(null)
    const { error: err } = await supabase.rpc('set_organization_active', {
      p_org_id: o.id,
      p_active: !o.is_active,
    })
    if (err) setError(err.message)
    else {
      setNotice(`${o.name} ${o.is_active ? 'deactivated' : 'activated'}.`)
      await loadOrgs()
    }
  }

  return (
    <div className="admin-container">
      <div className="admin-header">
        <div>
          <div className="kicker">Platform</div>
          <h1>🛡️ Super Admin — Organizations</h1>
          <p className="welcome-sub">Provision organizations, admins and members</p>
        </div>
        <div className="admin-header-actions">
          <Link to="/" className="btn btn-secondary">← Back</Link>
        </div>
      </div>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
      {notice && <div className="flash-message flash-success" role="status" aria-live="polite">{notice}</div>}

      <div className="admin-section">
        <div className="section-header">
          <h2>Create Organization</h2>
        </div>
        <form className="prov-form" onSubmit={createOrg}>
          <div className="form-row">
            <label htmlFor="org-name">Name</label>
            <input
              id="org-name"
              type="text"
              required
              placeholder="e.g. Junior Philippine Society"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label htmlFor="org-slug">Slug <span className="muted small">(optional)</span></label>
            <input
              id="org-slug"
              type="text"
              placeholder="auto from name"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" type="submit">Create Organization</button>
        </form>
      </div>

      <div className="admin-section">
        <div className="section-header">
          <h2>All Organizations</h2>
          <span className="badge badge-muted">{orgs.length} total</span>
        </div>
        {loading ? (
          <p className="small muted">Loading…</p>
        ) : orgs.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">🏢</div>
            <p><strong>No organizations yet</strong><br />Create one above to get started.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Members</th>
                  <th>Events</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id}>
                    <td>{o.id}</td>
                    <td><strong>{o.name}</strong></td>
                    <td><code>{o.slug}</code></td>
                    <td>{o.members}</td>
                    <td>{o.events}</td>
                    <td>
                      {o.is_active ? (
                        <span className="status-badge status-active">Active</span>
                      ) : (
                        <span className="status-badge status-inactive">Inactive</span>
                      )}
                    </td>
                    <td>
                      <div className="action-buttons">
                        <Link to={`/super-admin/org/${o.id}`} className="btn btn-sm btn-primary">Manage</Link>
                        <button className="btn btn-sm btn-secondary" type="button" onClick={() => void toggleActive(o)}>
                          {o.is_active ? 'Deactivate' : 'Activate'}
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
