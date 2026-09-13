import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

type Mode = 'signin' | 'forgot'

export default function LoginPage() {
  const { signIn, googleSignIn, recovery } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)
  const [resendSent, setResendSent] = useState(false)
  const [googleError, setGoogleError] = useState<string | null>(null)

  useEffect(() => {
    if (recovery) navigate('/settings', { replace: true })
  }, [recovery, navigate])

  async function signin(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setLoading(true)
    const err = await signIn(email, password)
    setLoading(false)
    if (err) {
      if (/not confirmed/i.test(err)) setUnconfirmedEmail(email)
      setError(err)
    } else {
      setUnconfirmedEmail(null)
      navigate('/')
    }
  }

  async function resendConfirmation() {
    if (!unconfirmedEmail) return
    setError(null)
    setResendSent(false)
    setLoading(true)
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: `${window.location.origin}/login` },
    })
    setLoading(false)
    if (error) setError(error.message)
    else setResendSent(true)
  }

  async function forgot(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setUnconfirmedEmail(null)
    setLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    })
    setLoading(false)
    if (error) {
      setError(error.message)
    } else {
      setInfo('If that email exists, a password reset link has been sent.')
    }
  }

  return (
    <div className="card">
      <h2>DIGITS Attendance</h2>
      {error && <div className="flash flash-error">{error}</div>}
      {info && <div className="flash flash-success">{info}</div>}

      {mode === 'signin' ? (
        <form onSubmit={signin}>
          <div className="form-row">
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div className="form-row">
            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : 'Sign in'}
          </button>
          {unconfirmedEmail && (
            <div className="flash flash-warning" style={{ marginTop: '0.75rem' }}>
              <p style={{ margin: 0 }}>Your email isn&apos;t confirmed yet. Check your inbox for a
              confirmation link, or resend it:</p>
              <button
                className="btn btn-link"
                type="button"
                onClick={resendConfirmation}
                disabled={loading}
              >
                {resendSent ? '✓ Resent — check your inbox' : 'Resend confirmation email'}
              </button>
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={forgot}>
          <div className="form-row">
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : 'Send reset link'}
          </button>
        </form>
      )}

      {mode === 'signin' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem', marginBottom: '0.5rem', color: 'var(--muted, #888)' }}>
            <hr style={{ flex: 1, border: 'none', borderTop: '1px solid var(--border, #ccc)' }} />
            <span style={{ fontSize: '0.85em' }}>or</span>
            <hr style={{ flex: 1, border: 'none', borderTop: '1px solid var(--border, #ccc)' }} />
          </div>
          <button
            type="button"
            className="btn"
            style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', width: '100%', background: '#fff', border: '1px solid var(--border, #ccc)', color: '#1a1a1a' }}
            disabled={loading}
            onClick={async () => {
              setGoogleError(null)
              const err = await googleSignIn()
              if (err) setGoogleError(err)
            }}
          >
            Continue with Google
          </button>
          {googleError && <div className="flash flash-error" style={{ marginTop: '0.5rem' }}>{googleError}</div>}
        </>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1rem' }}>
        {mode === 'signin' ? (
          <button className="btn btn-link" type="button" onClick={() => setMode('forgot')}>
            Forgot password?
          </button>
        ) : (
          <button className="btn btn-link" type="button" onClick={() => setMode('signin')}>
            Back to sign in
          </button>
        )}
        <Link className="btn btn-link" to="/register">
          Create account
        </Link>
      </div>
    </div>
  )
}