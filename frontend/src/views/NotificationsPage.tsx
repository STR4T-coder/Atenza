import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { Notification } from '../lib/types'

export default function NotificationsPage() {
  const { profile } = useAuth()
  const [items, setItems] = useState<Notification[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    if (!profile) return
    const { data, error: e } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(30)
    if (e) setError(e.message)
    else setItems(data ?? [])
  }

  useEffect(() => {
    void load()
  }, [profile?.id])

  async function markAllRead() {
    if (!profile) return
    await supabase.from('notifications').update({ is_read: 1 }).eq('user_id', profile.id)
    window.dispatchEvent(new Event('atenza:notifications-read'))
    setItems((prev) => (prev ?? []).map((n) => ({ ...n, is_read: 1 })))
  }

  const unread = (items ?? []).filter((n) => !n.is_read).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Inbox</div>
          <h1>Notifications</h1>
          <p className="welcome-sub">Announcement and attendance updates</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void markAllRead()} disabled={unread === 0}>
            Mark all read
          </button>
          <Link to="/announcements" className="btn btn-primary">📢 Announcements</Link>
        </div>
      </section>

      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      <section className="events-section">
        <div className="section-header">
          <h2>Recent</h2>
          <span className="badge badge-muted">{items ? `${unread} unread / ${items.length} total` : '—'}</span>
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {!items ? (
            <p className="small muted">Loading…</p>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">🔕</div>
              <p>No notifications yet.</p>
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: '10px 12px',
                  border: `1px solid ${n.is_read ? 'var(--border)' : 'var(--gold-border)'}`,
                  borderRadius: 10,
                  background: n.is_read ? 'white' : 'var(--gold-soft)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <strong style={{ fontSize: 13 }}>
                    {n.link ? <Link to={n.link} style={{ color: 'var(--maroon)' }}>{n.title}</Link> : n.title}
                  </strong>
                  <span className="small muted">{n.created_at?.slice(0, 16) || ''}</span>
                </div>
                {n.message && <p className="small muted" style={{ margin: '4px 0 0' }}>{n.message}</p>}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
