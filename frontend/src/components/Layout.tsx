import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { canAccessAdminPanel, canUseOfficerTools, fullName, isRepresentativeOnly, isSuperAdmin } from '../lib/types'

// Tailwind migration stage 1: this component is utility-only. Breakpoints are
// arbitrary (max-[760px] / max-[420px]) to match the legacy media queries in
// index.css exactly. `border-solid` is required while preflight stays off.
const navLink =
  'text-[0.85rem] text-muted no-underline hover:text-ink max-[760px]:text-[0.8rem] max-[420px]:text-[0.75rem]'

/** First tab stop on every route. Sits above the viewport (`-top-20`) until it
 *  has focus, so it never affects the layout or the visual parity of a page. */
const skipLink =
  'fixed -top-20 left-2 z-50 rounded-box border border-solid border-line bg-surface px-3 py-2 text-[0.85rem] text-brand-soft no-underline focus:top-2'

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, roles, signOut } = useAuth()
  const navigate = useNavigate()
  const [unread, setUnread] = useState(0)
  const [repMode, setRepMode] = useState<'officer' | 'student'>(() => {
    if (typeof window === 'undefined') return 'officer'
    return (window.localStorage.getItem('repMode') as 'officer' | 'student') || 'officer'
  })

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

  const representativeOnly = isRepresentativeOnly(profile, roles)
  const isOfficer = canUseOfficerTools(profile, roles)
  const canAccessAdmin = canAccessAdminPanel(profile, roles)

  function toggleRepMode() {
    const next = repMode === 'officer' ? 'student' : 'officer'
    setRepMode(next)
    window.localStorage.setItem('repMode', next)
    navigate(next === 'officer' ? '/scan' : '/')
  }
  const superAdmin = isSuperAdmin(profile)

  return (
    <div className="flex min-h-screen min-h-dvh flex-col">
      {/* WCAG 2.4.1 (Bypass Blocks, level A): the nav is repeated on every
          route, so keyboard users must be able to jump past it. Kept off-screen
          (`fixed -top-20`) instead of display:none so it stays the first
          tab stop; `focus:top-2` brings it into view. */}
      <a href="#main" className={skipLink}>Skip to main content</a>
      <header className="flex items-center justify-between gap-4 border-b border-x-0 border-t-0 border-solid border-line bg-surface px-6 py-3 max-[760px]:flex-col max-[760px]:items-stretch max-[760px]:px-4">
        <h1 className="min-w-0 text-[1.1rem] font-bold max-[760px]:text-center max-[760px]:text-base">
          DIGITS Attendance
        </h1>
        <nav className="flex min-w-0 flex-wrap items-center justify-end gap-3 max-[760px]:w-full max-[760px]:justify-center max-[760px]:gap-x-[0.7rem] max-[760px]:gap-y-[0.45rem] max-[420px]:gap-x-[0.55rem] max-[420px]:gap-y-[0.4rem]">
          {!representativeOnly && <NavLink className={navLink} to="/" end>Dashboard</NavLink>}
          {!representativeOnly && <NavLink className={navLink} to="/events">Events</NavLink>}
          {(isOfficer || (representativeOnly && repMode === 'officer')) && <NavLink className={navLink} to="/scan">Scan</NavLink>}
          {!representativeOnly && isOfficer && (
            <NavLink className={navLink} to="/announcements">Announcements</NavLink>
          )}
          {canAccessAdmin && <NavLink className={navLink} to="/admin">Admin</NavLink>}
          {superAdmin && <NavLink className={navLink} to="/super-admin">Super Admin</NavLink>}
          {isOfficer && <NavLink className={navLink} to="/analytics">Analytics</NavLink>}
          {isOfficer && <NavLink className={navLink} to="/archive">Archive</NavLink>}
          <NavLink className={navLink} to="/my-qr">
            {representativeOnly ? 'Student mode' : 'My QR'}
          </NavLink>
          <NavLink className={navLink} to="/settings">Settings</NavLink>
          <NavLink className={navLink} to="/sanctions">Sanctions</NavLink>
          <NavLink
            to="/notifications"
            className={`${navLink} relative inline-flex items-center gap-1`}
            aria-label="Notifications"
          >
            🔔
            {unread > 0 && (
              <span className="rounded-full bg-brand px-[0.35rem] py-[0.2rem] text-[0.7rem] leading-none text-white">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </NavLink>
          <span className="text-[0.8rem] text-muted max-[760px]:basis-full max-[760px]:text-center">
            {fullName(profile)}
          </span>
          {representativeOnly && (
            <button
              type="button"
              onClick={toggleRepMode}
              className="cursor-pointer border-0 bg-transparent p-0 text-[0.85rem] text-brand-soft max-[760px]:text-[0.8rem] max-[420px]:text-[0.75rem]"
            >
              {repMode === 'officer' ? 'Student mode' : 'Officer mode'}
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="cursor-pointer border-0 bg-transparent p-0 text-[0.85rem] text-brand-soft max-[760px]:text-[0.8rem] max-[420px]:text-[0.75rem]"
          >
            Log out
          </button>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[960px] flex-1 p-6 outline-none max-[760px]:px-3 max-[760px]:py-4 max-[420px]:px-2 max-[420px]:py-3">
        {children}
      </main>
    </div>
  )
}
