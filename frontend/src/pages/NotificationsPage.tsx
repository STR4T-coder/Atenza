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
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(30)
    if (error) setError(error.message)
    else setItems(data ?? [])
  }

  useEffect(() => {
    void load()
  }, [profile?.id])

  async function markAllRead() {
    if (!profile) return
    await supabase.from('notifications').update({ is_read: 1 }).eq('user_id', profile.id)
    setItems((prev) => (prev ?? []).map((n) => ({ ...n, is_read: 1 })))
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
        <h2 className="page-title" style={{ margin: 0 }}>Notifications</h2>
        <button className="btn" type="button" onClick={() => void markAllRead()}>
          Mark all read
        </button>
      </div>
      {error && <div className="flash flash-error">{error}</div>}
      {!items ? (
        <span className="spinner" />
      ) : items.length === 0 ? (
        <p className="muted">No notifications yet.</p>
      ) : (
        <div className="notif-list">
          {items.map((n) => {
            const body = n.link ? (
              <Link to={n.link} style={{ textDecoration: 'none' }}>{n.title}</Link>
            ) : (
              <strong>{n.title}</strong>
            )
            return (
              <div key={n.id} className={`notif-item${!n.is_read ? ' notif-unread' : ''}`}>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <span className="badge">{n.type}</span>
                  {body}
                </div>
                {n.message && <p className="muted" style={{ margin: '.25rem 0 0' }}>{n.message}</p>}
                <small className="muted">{n.created_at}</small>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}