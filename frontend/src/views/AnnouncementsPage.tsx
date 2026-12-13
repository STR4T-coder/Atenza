import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canPostAnnouncements } from '../lib/types'
import type { Announcement, Notification } from '../lib/types'

interface AnnouncementRow extends Announcement {
  events?: { event_name: string } | null
}

const PRIORITY_CLASS: Record<string, string> = {
  high: 'status-late',
  urgent: 'status-absent',
  normal: 'status-present',
}

export default function AnnouncementsPage() {
  const { profile, roles } = useAuth()
  const canPost = canPostAnnouncements(profile, roles)

  const [items, setItems] = useState<AnnouncementRow[] | null>(null)
  const [notifs, setNotifs] = useState<Notification[]>([])
  const [error, setError] = useState<string | null>(null)
  const [events, setEvents] = useState<{ event_id: string; event_name: string; event_date: string }[]>([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pushMsg, setPushMsg] = useState<string | null>(null)
  const [form, setForm] = useState({ event_id: '', title: '', message: '', priority: 'normal' })

  const load = useCallback(async () => {
    const [annRes, eventsRes, notifRes] = await Promise.all([
      supabase
        .from('announcements')
        .select('*, events(event_name)')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('events').select('event_id, event_name, event_date').order('event_date', { ascending: false }),
      profile
        ? supabase
            .from('notifications')
            .select('*')
            .eq('user_id', profile.id)
            .order('created_at', { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (annRes.error) setError(annRes.error.message)
    else setItems((annRes.data ?? []) as AnnouncementRow[])
    setEvents((eventsRes.data ?? []) as { event_id: string; event_name: string; event_date: string }[])
    setNotifs((notifRes.data ?? []) as Notification[])
  }, [profile?.id])

  useEffect(() => {
    void load()
  }, [load])

  async function post(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.event_id || !form.title.trim()) {
      setError('Event and title are required.')
      return
    }
    setSaving(true)
    const { error: e2 } = await supabase.rpc('create_announcement', {
      p_event_id: form.event_id,
      p_title: form.title.trim(),
      p_message: form.message.trim() || null,
      p_priority: form.priority,
    })
    setSaving(false)
    if (e2) {
      setError(e2.message)
      return
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(`📢 ${form.title.trim()}`, { body: form.message || `New announcement for ${form.event_id}` })
      } catch {
        /* push is best-effort */
      }
    }
    setForm({ event_id: '', title: '', message: '', priority: 'normal' })
    setShowForm(false)
    void load()
  }

  async function enablePush() {
    if (typeof Notification === 'undefined') {
      setPushMsg('Browser notifications are not supported here.')
      return
    }
    const permission = await Notification.requestPermission()
    setPushMsg(`Notifications: ${permission}`)
  }

  async function markAllRead() {
    if (!profile) return
    await supabase.from('notifications').update({ is_read: 1 }).eq('user_id', profile.id)
    window.dispatchEvent(new Event('atenza:notifications-read'))
    setNotifs((prev) => prev.map((n) => ({ ...n, is_read: 1 })))
  }

  return (
    <div style={{ maxWidth: 780, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="welcome-section">
        <div>
          <div className="kicker">Communications</div>
          <h1>Event announcements</h1>
          <p className="welcome-sub">Push + in-app notifications • Maroon &amp; Gold</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-ghost" type="button" onClick={() => void enablePush()}>
            🔔 Enable Push
          </button>
          {canPost && (
            <button className="btn btn-primary" type="button" onClick={() => setShowForm(true)}>
              ＋ New Announcement
            </button>
          )}
        </div>
      </section>

      {pushMsg && <div className="flash-message flash-success" role="status">{pushMsg}</div>}
      {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

      <section className="events-section">
        <div className="section-header">
          <h2>All Announcements</h2>
          <span className="badge badge-muted">{items ? `${items.length} total` : '—'}</span>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          {!items ? (
            <p className="small muted">Loading…</p>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">📭</div>
              <p>No announcements yet</p>
            </div>
          ) : (
            items.map((a) => (
              <div key={a.id} className="event-card" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <strong style={{ color: 'var(--maroon)' }}>{a.title}</strong>
                  <span className={`status-badge ${PRIORITY_CLASS[a.priority] ?? 'status-present'}`}>{a.priority}</span>
                </div>
                {a.message && <p className="small muted" style={{ margin: '6px 0' }}>{a.message}</p>}
                <div className="small muted" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span>📅 {a.created_at?.slice(0, 16) || ''}</span>
                  <span>•</span>
                  <span>Event: {a.events?.event_name || a.event_id}</span>
                  <span>•</span>
                  <span style={{ fontFamily: 'monospace' }}>{a.announcement_id}</span>
                </div>
              </div>
            ))
          )}
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          Announcements also create in-app notifications for every user and trigger browser push if allowed.
        </p>
      </section>

      <section className="events-section">
        <div className="section-header">
          <h2>Your notifications</h2>
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => void markAllRead()}>
            Mark all read
          </button>
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {notifs.length === 0 ? (
            <p className="small muted" style={{ textAlign: 'center', padding: 12 }}>No notifications</p>
          ) : (
            notifs.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: '10px 12px',
                  border: `1px solid ${n.is_read ? 'var(--border)' : 'var(--gold-border)'}`,
                  borderRadius: 10,
                  background: n.is_read ? 'white' : 'var(--gold-soft)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{n.title}</strong>
                  <span className="small muted">{n.created_at?.slice(0, 16) || ''}</span>
                </div>
                {n.message && <p className="small muted" style={{ margin: '4px 0 0' }}>{n.message}</p>}
              </div>
            ))
          )}
        </div>
      </section>

      {canPost && (
        <div
          id="annModal"
          className={`modal${showForm ? ' open' : ''}`}
          aria-hidden={!showForm}
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowForm(false)
          }}
        >
          <div className="modal-content">
            <div className="modal-head">
              <h2>New announcement</h2>
              <button className="close" type="button" onClick={() => setShowForm(false)} aria-label="Close">×</button>
            </div>
            <div className="modal-body">
              <form onSubmit={post}>
                <div className="form-group">
                  <label htmlFor="annEvent">Event *</label>
                  <select
                    id="annEvent"
                    value={form.event_id}
                    onChange={(e) => setForm((f) => ({ ...f, event_id: e.target.value }))}
                    required
                  >
                    <option value="">-- Select Event --</option>
                    {events.map((ev) => (
                      <option key={ev.event_id} value={ev.event_id}>
                        {ev.event_name} — {ev.event_date}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="annTitle">Title *</label>
                  <input
                    id="annTitle"
                    placeholder="e.g., Venue changed to Room 401"
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="annMsg">Message</label>
                  <textarea
                    id="annMsg"
                    rows={3}
                    placeholder="Details..."
                    value={form.message}
                    onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="annPri">Priority</label>
                  <select id="annPri" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
                    <option value="normal">Normal</option>
                    <option value="high">High — pushes immediately</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div className="modal-actions">
                  <button className="btn btn-ghost" type="button" onClick={() => setShowForm(false)}>Cancel</button>
                  <button className="btn btn-primary" type="submit" disabled={saving}>
                    {saving ? 'Publishing…' : 'Publish & Notify'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
