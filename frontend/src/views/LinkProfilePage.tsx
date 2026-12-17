import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

/** Bridge screen for the Google-OAuth flow (parity with Flask `link_profile`). */
export default function LinkProfilePage() {
  const { session, profile, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const [studentId, setStudentId] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const authEmail = session?.user?.email ?? ''

  if (!session) {
    navigate('/login', { replace: true })
    return null
  }
  if (profile) {
    navigate('/', { replace: true })
    return null
  }

  async function handleLink(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    const trimmed = studentId.trim()
    if (!/^\d{7}$/.test(trimmed)) {
      setError('Student ID must be exactly 7 digits (e.g. 2402417).')
      return
    }
    setLoading(true)
    const { error: rpcError } = await supabase.rpc('link_google_identity', {
      p_student_id: trimmed,
      p_email: authEmail.toLowerCase(),
    })
    setLoading(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    await refreshProfile()
    navigate('/', { replace: true })
  }

  return (
    <PublicLayout>
      <div className="auth-container">
        <div className="auth-card" style={{ maxWidth: 520 }}>
          <div className="auth-header">
            <h1>Link your account</h1>
            <p>Signed in as <strong>{authEmail}</strong></p>
          </div>

          <div className="form-section">
            <p className="small muted">
              Enter the student ID for the DIGITS profile you want to attach. Your school email must
              match the one on file. If it’s missing, ask a DIGITS administrator to verify and add it first.
            </p>
          </div>

          {error && <div className="flash-message flash-danger" role="alert">{error}</div>}

          <form className="auth-form" onSubmit={handleLink}>
            <div className="form-group">
              <label htmlFor="link-student-id">Student ID *</label>
              <input
                id="link-student-id"
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. 2402417"
                required
                inputMode="numeric"
                maxLength={7}
                autoComplete="off"
              />
              <small>7-digit number</small>
            </div>
            <div className="form-actions">
              <button className="btn btn-primary btn-block" type="submit" disabled={loading}>
                {loading ? 'Linking profile…' : 'Link profile'}
              </button>
            </div>
          </form>

          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'center' }}>
            <Link className="btn btn-link" to="/login">Use email/password instead</Link>
            <Link className="btn btn-link" to="/register-email">Register as a new student</Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
