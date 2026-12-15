import { useState } from 'react'
import { useNavigate, Link, Navigate } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { YEAR_SECTIONS } from '../lib/types'

type Step = 'credentials' | 'profile' | 'done'

/** Port of `templates/register_email.html` + `templates/register.html`. */
export default function RegisterPage() {
  const { signUp, refreshProfile, session, profile, profileUnavailable, loading: checking, signOut } = useAuth()
  const navigate = useNavigate()

  const [confirmationSent, setConfirmationSent] = useState(false)
  const step: Step = session ? 'profile' : confirmationSent ? 'done' : 'credentials'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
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
    setConfirmationSent(res.needsConfirmation)
  }

  async function submitProfile(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    if (!/^\d{7}$/.test(studentId)) {
      setError('Student ID must be 7 digits (e.g., 2402417).')
      return
    }
    if (!session?.user.email) {
      setError('Confirm your email and sign in to finish registration.')
      return
    }
    const accountEmail = session.user.email.toLowerCase()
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
      email: accountEmail,
      contact: contact.trim() || null,
      password_hash: null,
      is_verified: 1,
      is_active: 1,
      is_admin: 0,
      auth_user_id: session.user.id,
      created_at: new Date().toISOString(),
    })
    if (insertError && insertError.code !== '23505') {
      setLoading(false)
      setError(insertError.code === '42501' ? 'Profile not saved. Sign in again and retry. If this continues, contact a DIGITS administrator.' : insertError.message)
      return
    }
    if (insertError) {
      // Duplicate student_id from a bulk import → claim that profile instead.
      const { error: claimError } = await supabase.rpc('claim_profile', {
        p_student_id: studentId,
        p_email: accountEmail,
      })
      setLoading(false)
      if (claimError) {
        setError(`Failed to link profile: ${claimError.message}`)
        return
      }
    }
    setLoading(false)
    await refreshProfile()
    navigate('/')
  }

  const sections = YEAR_SECTIONS[year] ?? []
  if (checking) return <p role="status">Checking account…</p>
  if (profile || profileUnavailable) return <Navigate to="/" replace />

  if (step === 'done') {
    return (
      <PublicLayout>
        <div className="auth-container">
          <div className="auth-card" style={{ maxWidth: 520 }}>
            <div className="auth-header">
              <h1>Check your email</h1>
              <p>One more step to activate your account</p>
            </div>
            <div className="flash-message flash-success" role="status">
              Check <strong>{email}</strong> for a confirmation link. Confirm your email, then sign in to complete your student profile.
            </div>
            <Link className="btn btn-primary btn-block" to="/login" style={{ marginTop: 14 }}>
              Go to sign in
            </Link>
          </div>
        </div>
      </PublicLayout>
    )
  }

  return (
    <PublicLayout>
      <div className="auth-container register-page">
        <div className="auth-card">
          <div className="auth-header">
            <h1>{step === 'credentials' ? 'Create your account' : 'Complete your profile'}</h1>
            <p>{step === 'credentials' ? 'Start with your email and a password' : 'Register as a DIGITS member'}</p>
          </div>

          {error && <div className="flash-message flash-danger" role="alert">{error}</div>}
          {info && <div className="flash-message flash-success" role="status">{info}</div>}

          {step === 'credentials' ? (
            <div className="auth-form">
              <div className="form-section">
                <h3>Account Credentials</h3>
                <div className="form-group">
                  <label htmlFor="register-email">Email Address *</label>
                  <input
                    id="register-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="juan.delacruz@example.com"
                    autoComplete="email"
                    required
                  />
                  <small>We&apos;ll use this for your account and password recovery.</small>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="register-password">Create Password *</label>
                    <input
                      id="register-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="register-confirm-password">Confirm Password *</label>
                    <input
                      id="register-confirm-password"
                      type="password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      placeholder="Repeat password"
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-primary btn-block" onClick={submitCredentials} disabled={loading}>
                  {loading ? 'Checking…' : 'Continue'}
                </button>
                <Link to="/login" className="btn btn-link">Already have an account? Login</Link>
              </div>
            </div>
          ) : (
            <form className="auth-form" onSubmit={submitProfile}>
              <div className="form-section">
                <h3>Account Email</h3>
                <div className="form-group">
                  <div className="static-email" aria-label="Confirmed account email">{session?.user.email}</div>
                  <small>
                    <button type="button" className="btn btn-link" disabled={loading} onClick={() => void signOut()}>
                      Sign out
                    </button>
                  </small>
                </div>
              </div>

              <div className="form-section">
                <h3>Personal Information</h3>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="register-student-id">Student ID *</label>
                    <input
                      id="register-student-id"
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                      placeholder="e.g., 2402417"
                      required
                    />
                    <small>7-digit number</small>
                  </div>
                  <div className="form-group">
                    <label htmlFor="register-last-name">Last Name *</label>
                    <input
                      id="register-last-name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Dela Cruz"
                      autoComplete="family-name"
                      required
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="register-first-name">First Name *</label>
                    <input
                      id="register-first-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Juan"
                      autoComplete="given-name"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="register-middle-initial">Middle Initial</label>
                    <input
                      id="register-middle-initial"
                      maxLength={1}
                      value={middleInitial}
                      onChange={(e) => setMiddleInitial(e.target.value)}
                      placeholder="M"
                      autoComplete="additional-name"
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="register-year">Year Level *</label>
                    <select
                      id="register-year"
                      value={year}
                      onChange={(e) => {
                        setYear(e.target.value)
                        setSection('')
                      }}
                      required
                    >
                      <option value="">Select Year Level</option>
                      {Object.keys(YEAR_SECTIONS).map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="register-section">Section *</label>
                    <select
                      id="register-section"
                      value={section}
                      onChange={(e) => setSection(e.target.value)}
                      required
                      disabled={!year}
                    >
                      <option value="">{year ? 'Select Section' : 'Select Year First'}</option>
                      {sections.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <small className="small muted">
                      {year ? `${sections[0] ?? ''} – ${sections[sections.length - 1] ?? ''} available for ${year}` : 'Choose year to see sections'}
                    </small>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="register-gender">Gender *</label>
                  <select id="register-gender" value={gender} onChange={(e) => setGender(e.target.value)} required>
                    <option value="">Select Gender</option>
                    <option>Male</option>
                    <option>Female</option>
                    <option>Prefer not to say</option>
                  </select>
                </div>
              </div>

              <div className="form-section">
                <h3>Contact Information</h3>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="register-contact">Contact Number</label>
                    <input
                      id="register-contact"
                      type="tel"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      placeholder="09XX-XXX-XXXX"
                      autoComplete="tel"
                    />
                  </div>
                </div>
              </div>

              <div className="form-section">
                <h3>Profile Photo</h3>
                <p className="small muted">
                  Skip this for now — you can upload your photo later from <strong>Settings</strong> on
                  your dashboard. Until then, your initials will be shown as your profile picture.
                </p>
              </div>

              <div className="form-actions">
                <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
                  {loading ? 'Creating account…' : 'Register'}
                </button>
                <Link to="/login" className="btn btn-link">Already have an account? Login</Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </PublicLayout>
  )
}
