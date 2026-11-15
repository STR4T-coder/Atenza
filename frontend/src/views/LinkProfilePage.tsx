import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  btnLink,
  btnPrimary,
  card,
  cardTitle,
  fieldLabel,
  flash,
  flashError,
  formRow,
  input,
} from '../lib/ui'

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
    <div className={`${card} mx-auto my-12`}>
      <h2 className={cardTitle}>Link your account</h2>
      <p className="mt-1">
        Signed in as <strong>{authEmail}</strong>
      </p>
      <p className="mt-2">
        Enter the student ID for the DIGITS profile you want to attach. Your
        school email must match the one on file (or you can claim an unclaimed
        imported profile).
      </p>

      {error && <div role="alert" className={`${flash} ${flashError} mt-4`}>{error}</div>}

      <form onSubmit={handleLink} className="mt-4">
        <div className={formRow}>
          <label className={fieldLabel} htmlFor="link-student-id">Student ID</label>
          <input
            id="link-student-id"
            className={input}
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
        <button className={btnPrimary} type="submit" disabled={loading} aria-busy={loading} aria-label={loading ? 'Linking profile' : undefined}>
          {loading ? <span className="spinner" /> : 'Link profile'}
        </button>
      </form>

      <div className="mt-5 text-center">
        <Link className={btnLink} to="/login">
          Use email/password instead
        </Link>
        <span className="mt-2 block">
          <Link className={btnLink} to="/register">
            Register as a new student
          </Link>
        </span>
      </div>
    </div>
  )
}
