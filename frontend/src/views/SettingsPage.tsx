import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { fullName } from '../lib/types'
import { btnPrimary, card, cardTitle, fieldLabel, flash, flashError, flashSuccess, formRow, input, muted, pageTitle } from '../lib/ui'

export default function SettingsPage() {
  const { user, profile, roles, recovery, refreshProfile } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)
    if (next !== confirm) {
      setError('New passwords do not match.')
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
      // Re-signin with the new password so the current session stays valid.
      await supabase.auth.signInWithPassword({
        email: user?.email ?? '',
        password: next,
      })
    }
    setCurrent('')
    setNext('')
    setConfirm('')
    setMessage('Password updated successfully.')
  }

  return (
    <div className="max-w-[480px]">
      <h2 className={`${pageTitle} mb-4`}>Settings</h2>
      {/* legacy: .card with an inline `margin: 0 0 1rem` override */}
      <div className={`${card} mb-4`}>
        <h2 className={cardTitle}>{fullName(profile)}</h2>
        <p className={muted}>Student ID: {profile?.student_id}</p>
        <p className={muted}>Email: {user?.email}</p>
        <p className={muted}>Section: {profile?.section} ({profile?.year_level})</p>
        {roles.length > 0 && <p className={muted}>Roles: {roles.join(', ')}</p>}
      </div>

      <div className={card}>
        <h2 className={cardTitle}>Change password</h2>
        {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
        {message && <div role="status" className={`${flash} ${flashSuccess}`}>{message}</div>}
        <form onSubmit={changePassword}>
          {!recovery && (
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="settings-current-password">Current password</label>
              <input id="settings-current-password" className={input} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </div>
          )}
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="settings-new-password">New password</label>
            <input id="settings-new-password" className={input} type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="settings-confirm-password">Confirm new password</label>
            <input id="settings-confirm-password" className={input} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </div>
          <button className={btnPrimary} type="submit" disabled={loading} aria-busy={loading} aria-label={loading ? (recovery ? 'Setting new password' : 'Changing password') : undefined}>
            {loading ? <span className="spinner" /> : recovery ? 'Set new password' : 'Change password'}
          </button>
        </form>
      </div>
    </div>
  )
}
