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
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
              <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
            </svg>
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