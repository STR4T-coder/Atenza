import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canAccessAdminPanel, canUseOfficerTools, fullName, isAdmin, isRepresentativeOnly } from '../lib/types'

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, roles, signOut } = useAuth()
  const navigate = useNavigate()
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (!profile) return
    const pid = profile.id
    let active = true
    async function count() {
      const { count } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', pid)
        .eq('is_read', 0)
      if (active) setUnread(count ?? 0)
    }
    void count()
    const t = setInterval(() => void count(), 5000)
    return () => {
      active = false
      clearInterval(t)
    }
  }, [profile?.id])

  async function logout() {
    await signOut()
    navigate('/login')
  }

  const isAdminUser = isAdmin(profile)
  const representativeOnly = isRepresentativeOnly(profile, roles)
  const isOfficer = canUseOfficerTools(profile, roles)
  const canAccessAdmin = canAccessAdminPanel(profile, roles)

  return (
    <div className="layout">
      <header className="layout-header">
        <h1>DIGITS Attendance</h1>
        <nav>
          {!representativeOnly && <Link to="/">Dashboard</Link>}
          {!representativeOnly && <Link to="/events">Events</Link>}
          {(isOfficer || representativeOnly) && <Link to="/scan">Scan</Link>}
          {!representativeOnly && isOfficer && <Link to="/announcements">Announcements</Link>}
          {canAccessAdmin && <Link to="/admin">Admin</Link>}
          {isOfficer && <Link to="/analytics">Analytics</Link>}
          {representativeOnly ? <Link to="/my-qr">Student mode</Link> : <Link to="/my-qr">My QR</Link>}
          <Link to="/settings">Settings</Link>
          <Link to="/notifications" className="notif-bell" aria-label="Notifications">
            🔔{unread > 0 && <span className="notif-badge">{unread > 99 ? '99+' : unread}</span>}
          </Link>
          <span className="muted">{fullName(profile)}</span>
          <button type="button" onClick={logout}>
            Log out
          </button>
        </nav>
      </header>
      <main className="layout-main">{children}</main>
    </div>
  )
}