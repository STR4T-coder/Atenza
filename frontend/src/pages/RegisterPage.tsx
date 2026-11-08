import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { YEAR_SECTIONS } from '../lib/types'
import {
  btnLink,
  btnPrimary,
  cardCentered,
  cardTitle,
  fieldLabel,
  flash,
  flashError,
  flashSuccess,
  formRow,
  grid2,
  input,
} from '../lib/ui'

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
    <div className={cardCentered}>
      <h2 className={cardTitle}>Create account</h2>
      {error && <div role="alert" className={`${flash} ${flashError}`}>{error}</div>}
      {info && <div role="status" className={`${flash} ${flashSuccess}`}>{info}</div>}

      {step === 'credentials' && (
        <div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-email">Email</label>
            <input id="register-email" className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-password">Password</label>
            <input id="register-password" className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-confirm-password">Confirm password</label>
            <input id="register-confirm-password" className={input} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          </div>
          <button className={btnPrimary} onClick={submitCredentials} disabled={loading} aria-busy={loading} aria-label={loading ? 'Checking account details' : undefined}>
            {loading ? <span className="spinner" /> : 'Continue'}
          </button>
        </div>
      )}

      {step === 'profile' && (
        <form onSubmit={submitProfile}>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-profile-email">Email (from step 1)</label>
            <input id="register-profile-email" className={input} type="email" value={email} autoComplete="email" disabled />
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-student-id">Student ID (7 digits)</label>
            <input id="register-student-id" className={input} value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="2402417" required />
          </div>
          <div className={grid2}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-first-name">First name</label>
              <input id="register-first-name" className={input} value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" required />
            </div>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-middle-initial">Middle initial</label>
              <input id="register-middle-initial" className={input} maxLength={1} value={middleInitial} onChange={(e) => setMiddleInitial(e.target.value)} autoComplete="additional-name" />
            </div>
          </div>
          <div className={formRow}>
            <label className={fieldLabel} htmlFor="register-last-name">Last name</label>
            <input id="register-last-name" className={input} value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" required />
          </div>
          <div className={grid2}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-year">Year level</label>
              <select id="register-year" className={input} value={year} onChange={(e) => { setYear(e.target.value); setSection('') }} required>
                <option value="">Select year</option>
                {Object.keys(YEAR_SECTIONS).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-section">Section</label>
              <select id="register-section" className={input} value={section} onChange={(e) => setSection(e.target.value)} required disabled={!year}>
                <option value="">Select section</option>
                {sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className={grid2}>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-gender">Gender</label>
              <select id="register-gender" className={input} value={gender} onChange={(e) => setGender(e.target.value)} required>
                <option value="">Select</option>
                <option>Male</option>
                <option>Female</option>
              </select>
            </div>
            <div className={formRow}>
              <label className={fieldLabel} htmlFor="register-contact">Contact (optional)</label>
              <input id="register-contact" className={input} type="tel" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="tel" />
            </div>
          </div>
          <button className={btnPrimary} type="submit" disabled={loading} aria-busy={loading} aria-label={loading ? 'Creating account' : undefined}>
            {loading ? <span className="spinner" /> : 'Finish'}
          </button>
        </form>
      )}

      {step === 'done' && (
        <div className="text-center">
          <div role="status" className={`${flash} ${flashSuccess}`}>
            Account created! Supabase sent a confirmation link to <strong>{email}</strong>.
            Click it, then sign in.
          </div>
          <Link className={btnLink} to="/login">Go to sign in</Link>
        </div>
      )}

      {step !== 'done' && (
        <div className="mt-4 text-center">
          <Link className={btnLink} to="/login">Already have an account? Sign in</Link>
        </div>
      )}
    </div>
  )
}
