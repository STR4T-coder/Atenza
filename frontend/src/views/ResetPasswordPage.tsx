import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

/** Port of `templates/reset_password.html` (Supabase recovery flow). */
export default function ResetPasswordPage() {
  const { recovery } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  useEffect(() => {
    if (recovery) setInfo('Your recovery link is verified. Choose a new password below.')
  }, [recovery])

  async function sendLink(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setInfo(null)
    if (!email.trim()) {
      setError('Enter the email on your account.')
      return
    }
    setBusy(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setBusy(false)
    if (resetError) {
      setError(resetError.message)
      return
    }
    setInfo('Password reset link sent. Check your inbox, then follow the link to set a new password.')
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setInfo('Password updated. You can now sign in with your new password.')
  }

  return (
    <PublicLayout>
      <div className="auth-container reset-page">
        <div className="auth-card" style={{ maxWidth: 520 }}>
          <div className="auth-header">
            <h1>🔑 Reset Password</h1>
            <p>Verify your email to set a new password.</p>
          </div>

          {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
          {info && <div className="flash-message flash-success" role="status">{info}</div>}

          {recovery ? (
            <form className="auth-form" onSubmit={savePassword}>
              <div className="form-section">
                <h3>New Password</h3>
                <div className="form-group">
                  <label htmlFor="new_password">New Password *</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={show ? 'text' : 'password'}
                      id="new_password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Min 6 characters"
                      minLength={6}
                      autoComplete="new-password"
                      required
                      style={{ paddingRight: 42 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((value) => !value)}
                      aria-label={show ? 'Hide password' : 'Show password'}
                      style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}
                    >
                      {show ? '🙈' : '👁️'}
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="confirm_password">Confirm New Password *</label>
                  <input
                    type={show ? 'text' : 'password'}
                    id="confirm_password"
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder="Repeat password"
                    minLength={6}
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Saving…' : 'Reset Password'}
              </button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={sendLink}>
              <div className="form-section">
                <h3>Verify Identity</h3>
                <div className="form-group">
                  <label htmlFor="email">Email on file *</label>
                  <input
                    type="email"
                    id="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                  <small>We'll email a secure link from Supabase Auth.</small>
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          )}

          <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/login" className="btn btn-ghost" style={{ flex: 1 }}>← Back to Login</Link>
            <Link to="/register-email" className="btn btn-ghost" style={{ flex: 1 }}>Create Account</Link>
          </div>

          <div style={{ marginTop: 18, background: 'var(--gold-soft)', border: '2px solid var(--gold-border)', padding: '12px 14px' }}>
            <p className="small" style={{ margin: 0, color: '#6b5900', fontWeight: 700 }}>How it works</p>
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              Supabase Auth emails the recovery link. Open it on this device, set a new password, then log in.
            </p>
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
