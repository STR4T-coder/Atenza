import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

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
    <div className="card" style={{ maxWidth: 420, margin: '3rem auto' }}>
      <h2>Link your account</h2>
      <p style={{ marginTop: '0.25rem' }}>
        Signed in as <strong>{authEmail}</strong>
      </p>
      <p style={{ marginTop: '0.5rem' }}>
        Enter the student ID for the DIGITS profile you want to attach. Your
        school email must match the one on file (or you can claim an unclaimed
        imported profile).
      </p>

      {error && <div className="flash flash-error" style={{ marginTop: '1rem' }}>{error}</div>}

      <form onSubmit={handleLink} style={{ marginTop: '1rem' }}>
        <div className="form-row">
          <label>Student ID</label>
          <input
            type="text"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            placeholder="e.g. 2402417"
            required
            inputMode="numeric"
            maxLength={7}
            autoComplete="off"
          />
        </div>
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? <span className="spinner" /> : 'Link profile'}
        </button>
      </form>

      <div style={{ marginTop: '1.25rem', textAlign: 'center' }}>
        <Link className="btn btn-link" to="/login">
          Use email/password instead
        </Link>
        <span style={{ display: 'block', marginTop: '0.5rem' }}>
          <Link className="btn btn-link" to="/register">
            Register as a new student
          </Link>
        </span>
      </div>
    </div>
  )
}
