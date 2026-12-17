import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { UserProfile } from '../lib/types'
import type { ScannerIdentity } from '../lib/scannerIdentity'
import { cachedScanner, cacheScanner, scannerFor } from '../lib/scannerIdentity'

interface SignUpResult {
  error: string | null
  needsConfirmation: boolean
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: UserProfile | null
  scanner: ScannerIdentity | null
  profileUnavailable: boolean
  scanVerified: boolean
  roles: string[]
  loading: boolean
  recovery: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signUp: (email: string, password: string, emailRedirectTo?: string) => Promise<SignUpResult>
  googleSignIn: () => Promise<string | null>
  signOut: () => Promise<string | null>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

type ProfileState = {
  profile: UserProfile | null
  roles: string[]
  scanner: ScannerIdentity | null
  status: 'empty' | 'verified' | 'offline' | 'unavailable'
}
const emptyProfile: ProfileState = { status: 'empty', profile: null, roles: [], scanner: null }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const user = session?.user ?? null
  const [{ profile, roles, scanner, status }, setIdentity] = useState(emptyProfile)
  const profileUnavailable = status === 'unavailable' || (status === 'offline' && !profile)
  const scanVerified = status === 'verified' && !!scanner
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)
  const request = useRef(0)

  const loadProfile = useCallback(async (userId: string) => {
    const version = ++request.current
    function unavailable(status: number) {
      const temporary = status === 0 || status === 408 || status === 429 || status >= 500
      if (!temporary) cacheScanner(null)
      setIdentity({ ...emptyProfile, status: 'unavailable', scanner: temporary ? cachedScanner(userId) : null })
    }
    if (!navigator.onLine) return unavailable(0)
    const { data, error, status } = await supabase
      .from('users')
      .select('*')
      .eq('auth_user_id', userId)
      .maybeSingle()
    if (version !== request.current) return
    if (error) return unavailable(status)
    if (!data) {
      cacheScanner(null)
      setIdentity(emptyProfile)
      return
    }

    const rolesResponse = await supabase
      .from('officer_roles')
      .select('role')
      .eq('user_id', data.id)
      .eq('org_id', data.org_id)
      .eq('is_active', 1)
    if (version !== request.current) return
    if (rolesResponse.error) return unavailable(rolesResponse.status)
    const roles = rolesResponse.data.map(r => r.role)
    const identity = scannerFor(userId, data, roles)
    cacheScanner(identity)
    setIdentity({ status: navigator.onLine ? 'verified' : 'offline', profile: data, scanner: identity, roles })
  }, [])

  useEffect(() => {
    // INITIAL_SESSION also fires for a restored session. Don't let protected
    // deep links redirect until that account's profile and roles are ready.
    let account: string | undefined
    let generation = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id
      const current = ++generation
      clearTimeout(timer)
      request.current++
      if (id !== account || !id) {
        if (event === 'SIGNED_OUT' || (account && account !== id)) cacheScanner(null)
        setRecovery(false)
        setIdentity(emptyProfile)
        setLoading(Boolean(id))
      }
      account = id
      setSession(session)
      // Run Supabase calls outside the auth callback's session lock.
      if (id) timer = setTimeout(() => {
        void loadProfile(id).finally(() => {
          if (current === generation) setLoading(false)
        })
      }, 0)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })

    return () => {
      generation++
      request.current++
      clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [loadProfile])

  useEffect(() => {
    if (!user) return
    const offline = () => setIdentity(previous => ({ ...previous, status: 'offline' }))
    const retry = () => { if (navigator.onLine) void loadProfile(user.id) }
    window.addEventListener('offline', offline)
    window.addEventListener('online', retry)
    const interval = profileUnavailable ? window.setInterval(retry, 30000) : undefined
    return () => {
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', retry)
      window.clearInterval(interval)
    }
  }, [user, loadProfile, profileUnavailable])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (!error) setRecovery(false)
    return error?.message ?? null
  }, [])

  const signUp = useCallback(
    async (email: string, password: string, emailRedirectTo?: string): Promise<SignUpResult> => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: emailRedirectTo ? { emailRedirectTo } : undefined,
      })
      return {
        error: error?.message ?? null,
        needsConfirmation: !error && !data.session,
      }
    },
    [],
  )

  const googleSignIn = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}` },
    })
    return error?.message ?? null
  }, [])

  const signOut = useCallback(async () => {
    const failure = 'Could not sign out. Check your connection and try again.'
    try {
      const { error } = await supabase.auth.signOut()
      return error ? failure : null
    } catch {
      return failure
    }
  }, [])

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id)
  }, [user, loadProfile])

  return (
    <AuthContext.Provider
      value={{ session, user, profile, roles, scanner, scanVerified, profileUnavailable, loading, recovery, signIn, signUp, googleSignIn, signOut, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
