import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { Notification } from '../lib/types'
import { btn, flash, flashError, link, muted, pageTitle } from '../lib/ui'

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
      <div className="mb-4 flex items-center gap-4">
        <h2 className={pageTitle}>Notifications</h2>
        <button className={btn} type="button" onClick={() => void markAllRead()}>
          Mark all read
        </button>
      </div>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
      {!items ? (
        <span className="spinner" />
      ) : items.length === 0 ? (
        <p className={muted}>No notifications yet.</p>
      ) : (
        /* `.notif-list` / `.notif-item` / `.notif-unread` / `.badge` never had
           any CSS — these were plain block elements before the migration too. */
        <div>
          {items.map((n) => {
            const body = n.link ? (
              <Link to={n.link} className={link}>{n.title}</Link>
            ) : (
              <strong>{n.title}</strong>
            )
            return (
              <div key={n.id}>
                <div className="flex gap-4">
                  <span>{n.type}</span>
                  {body}
                </div>
                {n.message && <p className={`${muted} mt-1`}>{n.message}</p>}
                <small className={muted}>{n.created_at}</small>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
