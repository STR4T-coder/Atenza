import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

type Mode = 'signin' | 'forgot'

/**
 * Port of `templates/login.html` onto the pixel auth shell.
 *
 * The legacy form posted a Student ID + password; this app authenticates with
 * the Supabase email identity, so the first field is the account email. The
 * chrome (`auth-container-pixel`, `auth-card-pixel`, stars, strip, aux links)
 * is the original one — `styles/legacy.css` supplies every rule.
 */
export default function LoginPage() {
  const { signIn, googleSignIn, recovery } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)
  const [resendSent, setResendSent] = useState(false)
  const [googleError, setGoogleError] = useState<string | null>(null)

  useEffect(() => {
    if (recovery) navigate('/reset-password', { replace: true })
  }, [recovery, navigate])

  async function signin(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setLoading(true)
    const err = await signIn(email, password)
    setLoading(false)
    if (err) {
      if (/not confirmed/i.test(err)) {
        setUnconfirmedEmail(email)
        setInfo('Supabase has not confirmed this email yet.')
      }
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
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: `${window.location.origin}/login` },
    })
    setLoading(false)
    if (resendError) setError(resendError.message)
    else setResendSent(true)
  }

  async function forgot(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setUnconfirmedEmail(null)
    setLoading(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setLoading(false)
    if (resetError) setError(resetError.message)
    else setInfo('If that email exists, a password reset link has been sent.')
  }

  return (
    <PublicLayout>
      <section className="auth-container auth-container-pixel" aria-labelledby="login-title">
        <div className="auth-pixel-strip" aria-hidden="true" />
        <span className="auth-pixel-star auth-pixel-star-1" aria-hidden="true" />
        <span className="auth-pixel-star auth-pixel-star-2" aria-hidden="true" />
        <span className="auth-pixel-star auth-pixel-star-3" aria-hidden="true" />
        <span className="auth-pixel-star auth-pixel-star-4" aria-hidden="true" />
        <span className="auth-pixel-star auth-pixel-star-5" aria-hidden="true" />

        <div className="auth-card auth-card-pixel">
          <div className="auth-header auth-pixel-header">
            <div className="auth-pixel-lock" aria-hidden="true">🔒</div>
            <h1 id="login-title" className="auth-pixel-font auth-pixel-title">Login</h1>
            <p>
              Welcome back to <span className="auth-pixel-accent">DIGITS Attendance</span>
            </p>
          </div>

          {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
          {info && <div className="flash-message flash-success" role="status">{info}</div>}

          {mode === 'signin' ? (
            <form className="auth-form auth-pixel-form" onSubmit={signin}>
              <div className="form-group auth-pixel-field">
                <label className="auth-pixel-font auth-pixel-label" htmlFor="login-email">
                  Email
                </label>
                <input
                  className="auth-pixel-input"
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
              </div>

              <div className="form-group auth-pixel-field">
                <label className="auth-pixel-font auth-pixel-label" htmlFor="login-password">
                  Password
                </label>
                <div className="auth-pixel-password">
                  <input
                    className="auth-pixel-input"
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-pixel-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              {unconfirmedEmail && (
                <div className="flash-message flash-warning">
                  <p style={{ margin: 0 }}>Your email isn&apos;t confirmed yet. Check your inbox, or resend the link:</p>
                  <button type="button" className="btn btn-link" onClick={resendConfirmation} disabled={loading}>
                    {resendSent ? '✓ Resent — check your inbox' : 'Resend confirmation email'}
                  </button>
                </div>
              )}

              <div className="form-actions auth-pixel-actions">
                <button type="submit" className="btn auth-pixel-submit" disabled={loading}>
                  <span className="auth-pixel-font">{loading ? 'Signing in…' : 'Login'}</span>
                </button>
                <Link to="/register-email" className="auth-pixel-register">
                  Don't have an account? <span>Register</span>
                </Link>
              </div>
            </form>
          ) : (
            <form className="auth-form auth-pixel-form" onSubmit={forgot}>
              <div className="form-group auth-pixel-field">
                <label className="auth-pixel-font auth-pixel-label" htmlFor="login-reset-email">
                  Account email
                </label>
                <input
                  className="auth-pixel-input"
                  id="login-reset-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
                <small className="auth-pixel-hint">
                  &raquo; We&apos;ll email a secure reset link from Supabase Auth
                </small>
              </div>
              <div className="form-actions auth-pixel-actions">
                <button type="submit" className="btn auth-pixel-submit" disabled={loading}>
                  <span className="auth-pixel-font">{loading ? 'Sending…' : 'Send reset link'}</span>
                </button>
                <button type="button" className="auth-pixel-register" onClick={() => setMode('signin')}>
                  Back to <span>Login</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'signin' && (
            <>
              <div className="auth-pixel-divider" aria-hidden="true" />
              <div className="auth-aux auth-pixel-aux">
                <button
                  type="button"
                  className="auth-pixel-reset"
                  onClick={async () => {
                    setGoogleError(null)
                    const err = await googleSignIn()
                    if (err) setGoogleError(err)
                  }}
                  disabled={loading}
                >
                  <span className="auth-pixel-font">Continue with Google</span>
                </button>
                <button type="button" className="auth-pixel-reset" onClick={() => setMode('forgot')}>
                  <span className="auth-pixel-font">🔑 Forgot password? Reset it</span>
                </button>
                <p className="small muted auth-pixel-note">
                  Reset is verified by Supabase Auth via email.
                </p>
                {googleError && <div className="flash-message flash-danger">{googleError}</div>}
              </div>
            </>
          )}

          <p className="small muted auth-pixel-note auth-pixel-help">
            Need help? Contact your DIGITS officer.
          </p>
        </div>
      </section>
    </PublicLayout>
  )
}
