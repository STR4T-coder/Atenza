import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { fullName } from '../lib/types'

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
    <div style={{ maxWidth: 480 }}>
      <h2 className="page-title">Settings</h2>
      <div className="card" style={{ margin: '0 0 1rem' }}>
        <h2>{fullName(profile)}</h2>
        <p className="muted">Student ID: {profile?.student_id}</p>
        <p className="muted">Email: {user?.email}</p>
        <p className="muted">Section: {profile?.section} ({profile?.year_level})</p>
        {roles.length > 0 && <p className="muted">Roles: {roles.join(', ')}</p>}
      </div>

      <div className="card" style={{ margin: 0 }}>
        <h2>Change password</h2>
        {error && <div className="flash flash-error">{error}</div>}
        {message && <div className="flash flash-success">{message}</div>}
        <form onSubmit={changePassword}>
          {!recovery && (
            <div className="form-row">
              <label>Current password</label>
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </div>
          )}
          <div className="form-row">
            <label>New password</label>
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="form-row">
            <label>Confirm new password</label>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : recovery ? 'Set new password' : 'Change password'}
          </button>
        </form>
      </div>
    </div>
  )
}