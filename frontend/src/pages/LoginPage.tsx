import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  btnLink,
  btnPrimary,
  cardCentered,
  cardTitle,
  fieldLabel,
  flash,
  flashError,
  flashSuccess,
  flashWarning,
  formRow,
  input,
} from '../lib/ui'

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
    <div className={cardCentered}>
      <h2 className={cardTitle}>DIGITS Attendance</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
      {info && <div role="status" className={`${flash} ${flashSuccess}`}>{info}</div>}

      {mode === 'signin' ? (
        <form onSubmit={signin}>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="login-email">Email</label>
            <input
              id="login-email"
              className={input}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="login-password">Password</label>
            <input
              id="login-password"
              className={input}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          <button className={btnPrimary} type="submit" disabled={loading} aria-busy={loading} aria-label={loading ? 'Signing in' : undefined}>
            {loading ? <span className="spinner" /> : 'Sign in'}
          </button>
          {unconfirmedEmail && (
            <div role="status" className={`${flash} ${flashWarning} mt-3`}>
              <p className="m-0">Your email isn&apos;t confirmed yet. Check your inbox for a
              confirmation link, or resend it:</p>
              <button
                className={btnLink}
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
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="login-reset-email">Email</label>
            <input
              id="login-reset-email"
              className={input}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>
          <button className={btnPrimary} type="submit" disabled={loading} aria-busy={loading} aria-label={loading ? 'Sending reset link' : undefined}>
            {loading ? <span className="spinner" /> : 'Send reset link'}
          </button>
        </form>
      )}

      {mode === 'signin' && (
        <>
          {/* legacy used `var(--muted, #888)`, which rendered #888 (4.48:1 on
              the card). Uses the muted token now so it clears AA. */}
          <div className="mt-4 mb-2 flex items-center gap-2 text-muted">
            <hr className="flex-1 border-x-0 border-t border-b-0 border-solid border-line" />
            <span className="text-[0.85em]">or</span>
            <hr className="flex-1 border-x-0 border-t border-b-0 border-solid border-line" />
          </div>
          <button
            type="button"
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-box border border-solid border-line bg-white px-[.8rem] py-[.45rem] text-[.82rem] text-[#1a1a1a] transition-colors duration-150 max-[760px]:min-w-0 max-[760px]:px-[.7rem] max-[760px]:py-[.45rem] max-[760px]:text-center max-[760px]:text-[.8rem] max-[760px]:whitespace-normal"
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
          {googleError && <div role="alert" className={`${flash} ${flashError} mt-2`}>{googleError}</div>}
        </>
      )}

      <div className="mt-4 flex justify-between">
        {mode === 'signin' ? (
          <button className={btnLink} type="button" onClick={() => setMode('forgot')}>
            Forgot password?
          </button>
        ) : (
          <button className={btnLink} type="button" onClick={() => setMode('signin')}>
            Back to sign in
          </button>
        )}
        <Link className={btnLink} to="/register">
          Create account
        </Link>
      </div>
    </div>
  )
}
