import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { UserProfile } from '../lib/types'

interface SignUpResult {
  error: string | null
  needsConfirmation: boolean
  userId: string | null
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: UserProfile | null
  roles: string[]
  loading: boolean
  recovery: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signUp: (email: string, password: string, emailRedirectTo?: string) => Promise<SignUpResult>
  googleSignIn: () => Promise<string | null>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [roles, setRoles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('auth_user_id', userId)
      .maybeSingle()
    if (error || !data) {
      setProfile(null)
      setRoles([])
      return
    }

    // When Supabase Auth confirms the email (confirmation link clicked), mirror
    // that into the local profile so the Admin "pending" filter stays accurate.
    const { data: me } = await supabase.auth.getUser()
    if (data.is_verified !== 1 && me.user?.email_confirmed_at) {
      await supabase
        .from('users')
        .update({ is_verified: 1, is_active: 1 })
        .eq('id', data.id)
      setProfile({ ...data, is_verified: 1 })
    } else {
      setProfile(data)
    }

    const { data: rolesData } = await supabase
      .from('officer_roles')
      .select('role')
      .eq('user_id', data.id)
      .eq('is_active', 1)
    setRoles((rolesData ?? []).map((r) => r.role))
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) void loadProfile(session.user.id)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) void loadProfile(session.user.id)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })

    return () => subscription.unsubscribe()
  }, [loadProfile])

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
      if (error) return { error: error.message, needsConfirmation: false, userId: null }
      const needsConfirmation = !data.session
      return {
        error: null,
        needsConfirmation,
        userId: data.user?.id ?? null,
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
    await supabase.auth.signOut()
    setRecovery(false)
    setProfile(null)
    setRoles([])
  }, [])

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user.id)
  }, [user, loadProfile])

  return (
    <AuthContext.Provider
      value={{ session, user, profile, roles, loading, recovery, signIn, signUp, googleSignIn, signOut, refreshProfile }}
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