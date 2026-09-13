import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canPostAnnouncements } from '../lib/types'
import type { Announcement } from '../lib/types'

interface AnnouncementRow extends Announcement {
  events?: { event_name: string } | null
}

export default function AnnouncementsPage() {
  const { roles } = useAuth()
  const canPost = canPostAnnouncements(roles)

  const [items, setItems] = useState<AnnouncementRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [events, setEvents] = useState<{ event_id: string; event_name: string }[]>([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ event_id: '', title: '', message: '', priority: 'normal' })

  async function load() {
    const [{ data, error }, eventsRes] = await Promise.all([
      supabase
        .from('announcements')
        .select('*, events(event_name)')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('events').select('event_id, event_name').order('event_date', { ascending: false }),
    ])
    if (error) setError(error.message)
    else setItems((data ?? []) as AnnouncementRow[])
    setEvents((eventsRes.data ?? []) as { event_id: string; event_name: string }[])
  }

  useEffect(() => {
    void load()
  }, [])

  async function post(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.event_id || !form.title.trim()) {
      setError('Event and title are required.')
      return
    }
    setSaving(true)
    const { error } = await supabase.rpc('create_announcement', {
      p_event_id: form.event_id,
      p_title: form.title.trim(),
      p_message: form.message.trim() || null,
      p_priority: form.priority,
    })
    setSaving(false)
    if (error) {
      setError(error.message)
      return
    }
    setForm({ event_id: '', title: '', message: '', priority: 'normal' })
    setShowForm(false)
    void load()
  }

  return (
    <div>
      <h2 className="page-title">Announcements</h2>
      {error && <div className="flash flash-error">{error}</div>}

      {canPost && (
        <div style={{ marginBottom: '1rem' }}>
          <button className="btn btn-primary" type="button" onClick={() => setShowForm((s) => !s)}>
            {showForm ? 'Close form' : '+ New announcement'}
          </button>
        </div>
      )}

      {canPost && showForm && (
        <form className="card" onSubmit={post} style={{ marginBottom: '1.5rem' }}>
          <h3>Post announcement</h3>
          <div className="form-row">
            <label>Event</label>
            <select
              value={form.event_id}
              onChange={(e) => setForm((f) => ({ ...f, event_id: e.target.value }))}
              required
            >
              <option value="">Select event…</option>
              {events.map((ev) => (
                <option key={ev.event_id} value={ev.event_id}>
                  {ev.event_name} ({ev.event_id})
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label>Title</label>
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </div>
          <div className="form-row">
            <label>Message</label>
            <textarea
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              rows={3}
            />
          </div>
          <div className="form-row">
            <label>Priority</label>
            <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? <span className="spinner" /> : 'Post announcement'}
          </button>
        </form>
      )}

      {!items ? (
        <span className="spinner" />
      ) : items.length === 0 ? (
        <p className="muted">No announcements yet.</p>
      ) : (
        <div className="notif-list">
          {items.map((a) => (
            <div key={a.id} className="notif-item">
              <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                <span className={`badge${a.priority === 'high' ? ' badge-high' : ''}`}>{a.priority}</span>
                <strong>{a.title}</strong>
              </div>
              {a.message && <p style={{ margin: '.25rem 0 0' }}>{a.message}</p>}
              <small className="muted">
                {a.events?.event_name || a.event_id} · {a.created_at}
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}