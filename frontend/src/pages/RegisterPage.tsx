import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

const YEAR_SECTIONS: Record<string, string[]> = {
  '1st Year': ['AI11', 'AI12', 'AI13', 'AI14', 'AI15'],
  '2nd Year': ['AI21', 'AI22', 'AI23', 'AI24', 'AI25'],
  '3rd Year': ['AI31', 'AI32', 'AI33', 'AI34', 'AI35'],
  '4th Year': ['AI41', 'AI42', 'AI43', 'AI44', 'AI45'],
}

type Step = 'credentials' | 'profile' | 'done'

export default function RegisterPage() {
  const { signUp, refreshProfile } = useAuth()
  const navigate = useNavigate()

  const [step, setStep] = useState<Step>('credentials')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [pendingUserId, setPendingUserId] = useState<string | null>(null)
  const [needsConfirmation, setNeedsConfirmation] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const [studentId, setStudentId] = useState('')
  const [lastName, setLastName] = useState('')
  const [firstName, setFirstName] = useState('')
  const [middleInitial, setMiddleInitial] = useState('')
  const [year, setYear] = useState('')
  const [section, setSection] = useState('')
  const [gender, setGender] = useState('')
  const [contact, setContact] = useState('')

  async function submitCredentials() {
    setError(null)
    setInfo(null)
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    const res = await signUp(email, password, `${window.location.origin}/login`)
    setLoading(false)
    if (res.error) {
      setError(res.error)
      return
    }
    setPendingUserId(res.userId)
    setNeedsConfirmation(res.needsConfirmation)
    setStep('profile')
  }

  async function submitProfile(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    if (!/^\d{7}$/.test(studentId)) {
      setError('Student ID must be 7 digits (e.g., 2402417).')
      return
    }
    if (!pendingUserId) {
      setError('Missing auth identity. Please start over.')
      return
    }
    setLoading(true)

    // Check the student ID is unique on the local side. A pre-imported profile
    // that still has no Supabase login (auth_user_id NULL) is fine — we claim it
    // via claim_profile below instead of inserting a duplicate.
    const { data: existing } = await supabase
      .from('users')
      .select('id, auth_user_id')
      .eq('student_id', studentId)
      .maybeSingle()
    if (existing && existing.auth_user_id) {
      setLoading(false)
      setError('That student ID is already registered. Please login instead.')
      return
    }

    const { error: insertError } = await supabase.from('users').insert({
      student_id: studentId,
      last_name: lastName.trim(),
      first_name: firstName.trim(),
      middle_initial: middleInitial.trim().toUpperCase() || null,
      section,
      year_level: year,
      gender,
      email: email.toLowerCase(),
      contact: contact.trim() || null,
      password_hash: null,
      is_verified: needsConfirmation ? 0 : 1,
      is_active: 1,
      is_admin: 0,
      auth_user_id: pendingUserId,
      created_at: new Date().toISOString(),
    })
    if (insertError) {
      // Duplicate student_id from a bulk import → claim that profile instead.
      const { error: claimError } = await supabase.rpc('claim_profile', {
        p_student_id: studentId,
        p_email: email.toLowerCase(),
      })
      setLoading(false)
      if (claimError) {
        setError(`Failed to save profile: ${insertError.message}`)
        return
      }
    }
    setLoading(false)
    if (insertError && !needsConfirmation) {
      await refreshProfile()
      navigate('/')
      return
    }

    if (needsConfirmation) {
      setStep('done')
    } else {
      await refreshProfile()
      navigate('/')
    }
  }

  const sections = YEAR_SECTIONS[year] ?? []

  return (
    <div className="card">
      <h2>Create account</h2>
      {error && <div className="flash flash-error">{error}</div>}
      {info && <div className="flash flash-success">{info}</div>}

      {step === 'credentials' && (
        <div>
          <div className="form-row">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="form-row">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="form-row">
            <label>Confirm password</label>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </div>
          <button className="btn btn-primary" onClick={submitCredentials} disabled={loading}>
            {loading ? <span className="spinner" /> : 'Continue'}
          </button>
        </div>
      )}

      {step === 'profile' && (
        <form onSubmit={submitProfile}>
          <div className="form-row">
            <label>Email (from step 1)</label>
            <input type="email" value={email} disabled />
          </div>
          <div className="form-row">
            <label>Student ID (7 digits)</label>
            <input value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="2402417" required />
          </div>
          <div className="grid-2">
            <div className="form-row">
              <label>First name</label>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </div>
            <div className="form-row">
              <label>Middle initial</label>
              <input maxLength={1} value={middleInitial} onChange={(e) => setMiddleInitial(e.target.value)} />
            </div>
          </div>
          <div className="form-row">
            <label>Last name</label>
            <input value={lastName} onChange={(e) => setLastName(e.target.value)} required />
          </div>
          <div className="grid-2">
            <div className="form-row">
              <label>Year level</label>
              <select value={year} onChange={(e) => { setYear(e.target.value); setSection('') }} required>
                <option value="">Select year</option>
                {Object.keys(YEAR_SECTIONS).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label>Section</label>
              <select value={section} onChange={(e) => setSection(e.target.value)} required disabled={!year}>
                <option value="">Select section</option>
                {sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="form-row">
              <label>Gender</label>
              <select value={gender} onChange={(e) => setGender(e.target.value)} required>
                <option value="">Select</option>
                <option>Male</option>
                <option>Female</option>
              </select>
            </div>
            <div className="form-row">
              <label>Contact (optional)</label>
              <input value={contact} onChange={(e) => setContact(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : 'Finish'}
          </button>
        </form>
      )}

      {step === 'done' && (
        <div className="text-center">
          <div className="flash flash-success">
            Account created! Supabase sent a confirmation link to <strong>{email}</strong>.
            Click it, then sign in.
          </div>
          <Link className="btn btn-link" to="/login">Go to sign in</Link>
        </div>
      )}

      {step !== 'done' && (
        <div className="text-center" style={{ marginTop: '1rem' }}>
          <Link className="btn btn-link" to="/login">Already have an account? Sign in</Link>
        </div>
      )}
    </div>
  )
}