import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { fullName } from '../lib/types'

type PwdField = 'current' | 'next' | 'confirm'

export default function SettingsPage() {
  const { user, profile, roles, recovery, refreshProfile } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState<Record<PwdField, boolean>>({ current: false, next: false, confirm: false })
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [email, setEmail] = useState(profile?.email ?? '')
  const [contact, setContact] = useState(profile?.contact ?? '')
  const [photo, setPhoto] = useState(profile?.photo ?? '')
  const [profileMsg, setProfileMsg] = useState<string | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPhoto, setSavingPhoto] = useState(false)

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    if (next !== confirm) {
      setError('New passwords do not match.')
      return
    }
    if (next.length < 6) {
      setError('New password must be at least 6 characters.')
      return
    }
    if (!recovery && !current) {
      setError('Enter your current password.')
      return
    }
    setLoading(true)
    if (!recovery) {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user?.email ?? '',
        password: current,
      })
      if (signInError) {
        setLoading(false)
        setError('Current password is incorrect.')
        return
      }
    }
    const { error: updateError } = await supabase.auth.updateUser({ password: next })
    setLoading(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    if (recovery) {
      await supabase.auth.getSession()
      await refreshProfile()
    } else {
      await supabase.auth.signInWithPassword({ email: user?.email ?? '', password: next })
    }
    setCurrent('')
    setNext('')
    setConfirm('')
    setMessage('Password updated successfully.')
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    setProfileError(null)
    setProfileMsg(null)
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setProfileError('Please enter a valid email or leave blank.')
      return
    }
    setSavingProfile(true)
    const { error: e2 } = await supabase
      .from('users')
      .update({ email: email.trim() || null, contact: contact.trim() || null })
      .eq('id', profile.id)
    setSavingProfile(false)
    if (e2) {
      setProfileError(e2.message)
      return
    }
    await refreshProfile()
    setProfileMsg('Profile saved.')
  }

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2.5 * 1024 * 1024) {
      setProfileError('Photo must be under 2.5 MB.')
      return
    }
    setSavingPhoto(true)
    setProfileError(null)
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error()
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      setPhoto(canvas.toDataURL('image/jpeg', 0.82))
    } catch {
      setProfileError('Cannot read this image. Please choose another photo.')
    } finally {
      URL.revokeObjectURL(url)
      setSavingPhoto(false)
    }
  }

  async function savePhoto(e: React.FormEvent) {
    e.preventDefault()
    if (!profile) return
    setProfileError(null)
    setProfileMsg(null)
    setSavingPhoto(true)
    const { error: e2 } = await supabase.from('users').update({ photo: photo || null }).eq('id', profile.id)
    setSavingPhoto(false)
    if (e2) {
      setProfileError(e2.message)
      return
    }
    await refreshProfile()
    setProfileMsg('Profile photo updated.')
  }

  function toggle(field: PwdField) {
    setShow((s) => ({ ...s, [field]: !s[field] }))
  }

  const initials = `${profile?.first_name?.[0] ?? ''}${profile?.last_name?.[0] ?? ''}`.toUpperCase()

  return (
    <div className="settings-container">
      <h1>Settings</h1>

      <div className="settings-grid">
        <div className="settings-card">
          <h2>Change password</h2>
          {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
          {message && <div className="flash-message flash-success" role="status">{message}</div>}
          <form className="settings-form" onSubmit={changePassword}>
            {!recovery && (
              <div className="form-group">
                <label htmlFor="current_password">Current Password</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={show.current ? 'text' : 'password'}
                    id="current_password"
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                    autoComplete="current-password"
                    style={{ paddingRight: 42 }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => toggle('current')}
                    aria-label={show.current ? 'Hide password' : 'Show password'}
                    style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
                  >
                    {show.current ? '🙈' : '👁️'}
                  </button>
                </div>
              </div>
            )}

            <div className="form-group">
              <label htmlFor="new_password">New Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={show.next ? 'text' : 'password'}
                  id="new_password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  minLength={6}
                  autoComplete="new-password"
                  style={{ paddingRight: 42 }}
                  required
                />
                <button
                  type="button"
                  onClick={() => toggle('next')}
                  aria-label={show.next ? 'Hide password' : 'Show password'}
                  style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
                >
                  {show.next ? '🙈' : '👁️'}
                </button>
              </div>
              <small>Minimum 6 characters</small>
            </div>

            <div className="form-group">
              <label htmlFor="confirm_password">Confirm New Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={show.confirm ? 'text' : 'password'}
                  id="confirm_password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  style={{ paddingRight: 42 }}
                  required
                />
                <button
                  type="button"
                  onClick={() => toggle('confirm')}
                  aria-label={show.confirm ? 'Hide password' : 'Show password'}
                  style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
                >
                  {show.confirm ? '🙈' : '👁️'}
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Updating…' : recovery ? 'Set New Password' : 'Update Password'}
            </button>
          </form>
        </div>

        <div className="settings-card">
          <h2>Update profile</h2>
          <p className="small muted" style={{ marginBottom: 12 }}>
            Changes save to your profile instantly. Email/contact are editable; ID/section require admin.
          </p>
          {profileError && <div className="flash-message flash-danger" role="alert">{profileError}</div>}
          {profileMsg && <div className="flash-message flash-success" role="status">{profileMsg}</div>}
          <form className="settings-form" onSubmit={saveProfile}>
            <div className="form-group">
              <label htmlFor="email">Email Address</label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div className="form-group">
              <label htmlFor="contact">Contact Number</label>
              <input
                type="text"
                id="contact"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="09XX-XXX-XXXX"
                pattern="09[0-9]{9}"
                title="11 digits starting with 09"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={savingProfile}>
              {savingProfile ? 'Saving…' : 'Save Changes'}
            </button>
          </form>
        </div>

        <div className="settings-card">
          <h2>Profile photo</h2>
          <p className="small muted" style={{ marginBottom: 12 }}>
            Upload a photo of yourself. Until then your initials are used.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 14 }}>
            <div className="profile-photo" id="photoPreviewWrap">
              {photo ? (
                <img
                  src={photo}
                  alt="Profile Photo"
                  style={{ width: 96, height: 96, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--gold)' }}
                />
              ) : (
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: '50%',
                    background: 'var(--maroon)',
                    color: 'var(--gold)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: 28,
                    border: '2px solid var(--gold)',
                  }}
                >
                  {initials}
                </div>
              )}
            </div>
            <div className="small muted" id="photoPreviewName" style={{ lineHeight: 1.5 }}>
              {fullName(profile)}<br />
              {profile?.student_id}
            </div>
          </div>
          <form className="settings-form" onSubmit={savePhoto}>
            <div className="form-group">
              <label htmlFor="photo">Choose Photo</label>
              <input type="file" id="photo" accept="image/*" disabled={savingPhoto} onChange={(e) => void pickPhoto(e)} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={savingPhoto}>
              {savingPhoto ? 'Uploading…' : 'Upload Photo'}
            </button>
          </form>
        </div>

        <div className="settings-card">
          <h2>Profile information</h2>
          <div className="profile-info">
            <div className="profile-row">
              <span className="profile-label">Student ID:</span>
              <span className="profile-value">{profile?.student_id}</span>
            </div>
            <div className="profile-row">
              <span className="profile-label">Name:</span>
              <span className="profile-value">{fullName(profile)}</span>
            </div>
            <div className="profile-row">
              <span className="profile-label">Section:</span>
              <span className="profile-value">{profile?.section}</span>
            </div>
            <div className="profile-row">
              <span className="profile-label">Year Level:</span>
              <span className="profile-value">{profile?.year_level}</span>
            </div>
            <div className="profile-row">
              <span className="profile-label">Gender:</span>
              <span className="profile-value">{profile?.gender}</span>
            </div>
            <div className="profile-row">
              <span className="profile-label">Roles:</span>
              <span className="profile-value">{roles.length ? roles.join(', ') : 'None'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
