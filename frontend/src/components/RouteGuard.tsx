import { Navigate, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from '../context/AuthContext'
import { canAccessAdminPanel } from '../lib/types'

export function ProfileUnavailable() {
  const { scanner, refreshProfile } = useAuth()
  if (scanner) return <Navigate to="/scan" replace />
  return <main className="empty-state">
    <p role="status">Cannot verify your profile. Reconnect to continue. Saved scans stay on this device.</p>
    <button className="btn btn-primary" onClick={() => void refreshProfile()}>Retry</button>
  </main>
}

export default function RouteGuard({ children }: { children: ReactNode }) {
  const { session, loading, profile, profileUnavailable } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="mt-12 text-center">
        {/* .spinner stays a legacy class until Stage 5 — 10 pages still use it. */}
        <span className="spinner" />
      </div>
    )
  }
  if (!session) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }
  if (profileUnavailable) return <ProfileUnavailable />
  if (profile === null && session) {
    // Signed in to Supabase but no local profile yet.
    return <Navigate to="/link-profile" replace />
  }
  return <>{children}</>
}

export function AdminGuard({ children }: { children: ReactNode }) {
  const { profile, roles, session, loading } = useAuth()
  if (loading) {
    return (
      <div className="mt-12 text-center">
        <span className="spinner" />
      </div>
    )
  }
  if (!session) return <Navigate to="/login" replace />
  if (!canAccessAdminPanel(profile, roles)) return <Navigate to="/" replace />
  return <>{children}</>
}

export function OfficerGuard({ children }: { children: ReactNode }) {
  const { scanner, session, loading, profileUnavailable } = useAuth()
  if (loading) {
    return (
      <div className="mt-12 text-center">
        <span className="spinner" />
      </div>
    )
  }
  if (!session) return <Navigate to="/login" replace />
  if (!scanner && profileUnavailable) return <ProfileUnavailable />
  if (!scanner || scanner.auth_user_id !== session.user.id) return <Navigate to="/" replace />
  return <>{children}</>
}
