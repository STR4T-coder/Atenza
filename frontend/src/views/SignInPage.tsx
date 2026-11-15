import { useState } from 'react'
import SignInCard from '../components/SignInCard'
import { useAuth } from '../context/AuthContext'

/**
 * Standalone Gmail verification entry point.
 *
 * NOTE: the Google provider is not enabled in the Supabase Dashboard yet
 * (Authentication -> Providers), so `googleSignIn()` currently fails for
 * everyone. This page stays off the main navigation until that is turned on;
 * /login keeps the working email/password flow.
 */
export default function SignInPage() {
  const { googleSignIn } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleGmailSignIn() {
    setError(null)
    setLoading(true)
    const err = await googleSignIn()
    // Success navigates away via the OAuth redirect; only failures return here.
    setLoading(false)
    if (err) setError(err)
  }

  return (
    <SignInCard
      onGmailSignIn={handleGmailSignIn}
      loading={loading}
      error={error}
      brand="DIGITS Attendance"
    />
  )
}
