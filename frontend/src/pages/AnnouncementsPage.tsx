import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canPostAnnouncements } from '../lib/types'
import type { Announcement } from '../lib/types'
import { btnPrimary, card, fieldLabel, flash, flashError, formRow, input, muted, pageTitle, textarea } from '../lib/ui'

interface AnnouncementRow extends Announcement {
  events?: { event_name: string } | null
}

export default function AnnouncementsPage() {
  const { profile, roles } = useAuth()
  const canPost = canPostAnnouncements(profile, roles)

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
      <h2 className={`${pageTitle} mb-4`}>Announcements</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}

      {canPost && (
        <div className="mb-4">
          <button className={btnPrimary} type="button" aria-expanded={showForm} aria-controls="announcement-form" onClick={() => setShowForm((s) => !s)}>
            {showForm ? 'Close form' : '+ New announcement'}
          </button>
        </div>
      )}

      {canPost && showForm && (
        /* legacy: .card (margin: 2rem auto) with an inline 1.5rem bottom override */
        <form id="announcement-form" className={`${card} mx-auto mt-8 mb-6`} onSubmit={post}>
          <h3>Post announcement</h3>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="announcement-event">Event</label>
            <select
              id="announcement-event"
              className={input}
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
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="announcement-title">Title</label>
            <input
              id="announcement-title"
              className={input}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="announcement-message">Message</label>
            <textarea
              id="announcement-message"
              className={textarea}
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              rows={3}
            />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="announcement-priority">Priority</label>
            <select id="announcement-priority" className={input} value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <button className={btnPrimary} type="submit" disabled={saving} aria-busy={saving} aria-label={saving ? 'Posting announcement' : undefined}>
            {saving ? <span className="spinner" /> : 'Post announcement'}
          </button>
        </form>
      )}

      {!items ? (
        <span className="spinner" />
      ) : items.length === 0 ? (
        <p className={muted}>No announcements yet.</p>
      ) : (
        /* `.notif-list` / `.notif-item` / `.badge` never had any CSS. */
        <div>
          {items.map((a) => (
            <div key={a.id}>
              <div className="flex items-center gap-4">
                <span>{a.priority}</span>
                <strong>{a.title}</strong>
              </div>
              {a.message && <p className="mt-1">{a.message}</p>}
              <small className={muted}>
                {a.events?.event_name || a.event_id} · {a.created_at}
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
