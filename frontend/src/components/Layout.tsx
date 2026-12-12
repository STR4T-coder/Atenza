import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  canAccessAdminPanel,
  canPostAnnouncements,
  canUseOfficerTools,
  fullName,
  isRepresentativeOnly,
  isSuperAdmin,
} from '../lib/types'

/**
 * Port of `templates/base.html`.
 *
 * The legacy stylesheet (`src/styles/legacy.css`) is imported globally, so this
 * component deliberately uses the original class names — `.navbar`, `.sidebar`,
 * `.app-shell`, `.nav-link`, `.audio-dock`, `.footer`, … — instead of Tailwind
 * utilities. That keeps the Flask UI/UX intact while the React app owns the
 * markup.
 */

const BGM_SRC = '/sound/UI%20sfx/8BIT%20BGM.mp3'
const BGM_KEY = 'digits-background-music-muted'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface OrgOption {
  id: number
  name: string
  slug: string
  is_active: boolean
  is_admin: boolean
  current: boolean
}

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, roles, signOut, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [unread, setUnread] = useState(0)
  const [orgs, setOrgs] = useState<OrgOption[]>([])
  const [currentOrgId, setCurrentOrgId] = useState<number | null>(null)
  const [switchingOrg, setSwitchingOrg] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem('digits-sidebar-collapsed') === 'true'
  })
  const [muted, setMuted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(BGM_KEY) === 'true'
  })
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null)
  const [isIos, setIsIos] = useState(false)
  const [offline, setOffline] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const startedRef = useRef(false)

  // -- unread notification badge (poll every 5s, same as legacy fragment-nav)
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

  // -- organization switcher (legacy base.html only shows it for multi-org users)
  useEffect(() => {
    if (!profile) {
      setOrgs([])
      setCurrentOrgId(null)
      return
    }
    let active = true
    void (async () => {
      const { data, error } = await supabase.rpc('list_my_organizations')
      if (!active || error || !Array.isArray(data)) return
      const rows = data as OrgOption[]
      setOrgs(rows)
      setCurrentOrgId(rows.find((o) => o.current)?.id ?? rows[0]?.id ?? null)
    })()
    return () => {
      active = false
    }
  }, [profile?.id])

  async function switchOrg(orgId: number) {
    if (orgId === currentOrgId) return
    setSwitchingOrg(true)
    const { error } = await supabase.rpc('switch_org', { p_org_id: orgId })
    if (error) {
      setSwitchingOrg(false)
      window.alert(error.message)
      return
    }
    setCurrentOrgId(orgId)
    await refreshProfile()
    // Org-scoped queries key off users.org_id, so reload the shell on the
    // dashboard like the legacy POST /switch-org redirect did.
    window.location.assign('/')
  }

  // -- body classes drive the legacy layout (sidebar offset / mobile drawer)
  useEffect(() => {
    document.body.classList.add('app-authenticated')
    return () => document.body.classList.remove('app-authenticated')
  }, [])

  useEffect(() => {
    document.body.classList.toggle('sidebar-collapsed', collapsed)
  }, [collapsed])

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.key])

  // -- offline banner
  useEffect(() => {
    function update() {
      const isOffline = !navigator.onLine
      setOffline(isOffline)
      document.documentElement.setAttribute('data-offline', isOffline ? '1' : '0')
    }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    update()
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  // -- PWA install prompt (beforeinstallprompt + iOS fallback)
  useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(window.navigator.userAgent)
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    if (standalone) return
    setIsIos(ios)
    function onPrompt(event: Event) {
      event.preventDefault()
      setInstallEvent(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', () => setInstallEvent(null))
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  // -- background music: start on first gesture unless the user muted it
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.volume = 0.15
    audio.loop = true
    audio.muted = muted
    function start() {
      const el = audioRef.current
      if (!el || startedRef.current) return
      startedRef.current = true
      if (localStorage.getItem(BGM_KEY) !== 'true') el.play().catch(() => undefined)
    }
    function pauseWhenHidden() {
      const el = audioRef.current
      if (!el) return
      if (document.hidden) el.pause()
      else if (!el.muted) el.play().catch(() => undefined)
    }
    document.addEventListener('pointerdown', start, { once: true })
    document.addEventListener('keydown', start, { once: true })
    document.addEventListener('visibilitychange', pauseWhenHidden)
    return () => {
      document.removeEventListener('pointerdown', start)
      document.removeEventListener('keydown', start)
      document.removeEventListener('visibilitychange', pauseWhenHidden)
    }
  }, [])

  function toggleMusic() {
    const next = !muted
    setMuted(next)
    localStorage.setItem(BGM_KEY, String(next))
    const audio = audioRef.current
    if (!audio) return
    audio.muted = next
    if (!next) {
      startedRef.current = true
      audio.play().catch(() => undefined)
    }
  }

  function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    localStorage.setItem('digits-sidebar-collapsed', String(next))
  }

  async function install() {
    if (installEvent) {
      await installEvent.prompt()
      await installEvent.userChoice
      setInstallEvent(null)
      return
    }
    if (isIos) window.alert('In Safari, tap Share, then Add to Home Screen.')
  }

  async function logout() {
    await signOut()
    navigate('/login')
  }

  const representativeOnly = isRepresentativeOnly(profile, roles)
  const isOfficer = canUseOfficerTools(profile, roles)
  const canAccessAdmin = canAccessAdminPanel(profile, roles)
  const canAnnounce = canPostAnnouncements(profile, roles)
  const superAdmin = isSuperAdmin(profile)
  const repMode = (typeof window !== 'undefined' && localStorage.getItem('repMode')) || 'officer'
  const accessLabel = canAccessAdmin ? 'ADMIN' : isOfficer ? 'OFFICER' : representativeOnly ? 'REPRESENTATIVE' : 'STUDENT'
  const currentOrgName = orgs.find((o) => o.id === currentOrgId)?.name
  const orgLine = currentOrgName
    ? `🏢 ${currentOrgName}`
    : profile?.student_id
      ? `🆔 ${profile.student_id}`
      : ''

  return (
    <>
      <a href="#main" className="skip-link" style={{ position: 'absolute', left: -9999 }}>
        Skip to main content
      </a>
      <audio ref={audioRef} src={BGM_SRC} preload="none" loop />

      <nav className="navbar" aria-label="Primary">
        <div className="nav-container">
          <button
            id="navToggle"
            className="nav-tool nav-toggle"
            type="button"
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            aria-controls="primaryMenu"
            onClick={() => setSidebarOpen(true)}
          >
            <span aria-hidden="true">☰</span>
            <span className="nav-tool-label">Menu</span>
          </button>
          <button
            id="sidebarDesktopToggle"
            className="nav-tool sidebar-desktop-toggle"
            type="button"
            aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'}
            title={collapsed ? 'Show sidebar' : 'Hide sidebar'}
            aria-pressed={collapsed}
            aria-controls="primaryMenu"
            onClick={toggleCollapsed}
          >
            <span aria-hidden="true">◀</span>
          </button>
          <div className="nav-context">DIGITS ATTENDANCE</div>
          <div className="nav-tools">
            <NavLink to="/notifications" className="nav-tool" aria-label="Notifications">
              <span aria-hidden="true">🔔</span>
              {unread > 0 && <span className="nav-badge officer">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          </div>
        </div>
      </nav>

      <aside
        id="primaryMenu"
        className={`sidebar${sidebarOpen ? ' is-open' : ''}`}
        aria-label="Application navigation"
      >
        <div className="sidebar-brand">
          <Link to="/" aria-label="DIGITS home" id="brandLogoLink">
            <span className="brand-logo" aria-hidden="true">
              <img src="/img/digits-nav-logo.svg" alt="" />
            </span>
            <span className="brand-text">DIGITS</span>
          </Link>
          <button
            id="sidebarClose"
            className="sidebar-close"
            type="button"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          >
            ×
          </button>
        </div>

        <div className="sidebar-profile">
          <span className="sidebar-profile-label">CURRENT USER</span>
          <strong>{fullName(profile) || 'GUEST PLAYER'}</strong>
          <span>{accessLabel}</span>
          {orgLine && <span className="sidebar-org-name">{orgLine}</span>}
        </div>

        <div className="nav-menu">
          {representativeOnly ? (
            <>
              <button
                id="studentModeToggle"
                type="button"
                className="nav-link"
                aria-pressed={repMode === 'student'}
                aria-label="Switch mode"
                onClick={() => {
                  const next = repMode === 'officer' ? 'student' : 'officer'
                  localStorage.setItem('repMode', next)
                  navigate(next === 'officer' ? '/scan' : '/')
                }}
              >
                {repMode === 'student' ? 'OFFICER MODE' : 'STUDENT MODE'}
              </button>
              <NavLink to="/scan" className="nav-link">Scan</NavLink>
              {repMode === 'student' && (
                <>
                  <NavLink to="/" end className="nav-link">Dashboard</NavLink>
                  <NavLink to="/announcements" className="nav-link">Announce</NavLink>
                  <NavLink to="/my-qr" className="nav-link">QR Code</NavLink>
                </>
              )}
            </>
          ) : (
            <>
              <NavLink to="/my-qr" className="nav-link">QR Code</NavLink>
              {isOfficer && <NavLink to="/scan" className="nav-link">Scan</NavLink>}
              {isOfficer && <NavLink to="/offline#reviews" className="nav-link">Scan Reviews</NavLink>}
              {isOfficer && <NavLink to="/officer" className="nav-link">Officer</NavLink>}
              <NavLink to="/" end className="nav-link">Dashboard</NavLink>
              <NavLink to="/announcements" className="nav-link">Announce</NavLink>
            </>
          )}

          {isOfficer && (
            <>
              <NavLink to="/analytics" className="nav-link">Analytics</NavLink>
              <NavLink to="/archive" className="nav-link">Archive</NavLink>
            </>
          )}
          <NavLink to="/sanctions" className="nav-link">Sanctions</NavLink>
          <NavLink to="/settings" className="nav-link">Settings</NavLink>
          {orgs.length > 1 && (
            <div className="nav-org-switch" style={{ margin: 0 }}>
              <label className="sr-only" htmlFor="orgSwitchSelect">
                Switch organization
              </label>
              <select
                id="orgSwitchSelect"
                className="nav-link"
                style={{ width: '100%' }}
                value={currentOrgId ?? ''}
                disabled={switchingOrg}
                onChange={(e) => void switchOrg(Number(e.target.value))}
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    🏢 {o.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {canAccessAdmin && (
            <NavLink to="/admin" className="nav-link" style={{ color: 'var(--gold)' }}>Admin</NavLink>
          )}
          {superAdmin && (
            <NavLink to="/super-admin" className="nav-link" style={{ color: 'var(--gold)' }}>🛡️ Super Admin</NavLink>
          )}
          {(installEvent || isIos) && (
            <button
              id="installAppButton"
              type="button"
              className="nav-link"
              style={{ border: 0, background: 'none', cursor: 'pointer', color: 'var(--gold)', textAlign: 'left' }}
              aria-label="Install DIGITS app"
              onClick={() => void install()}
            >
              ⬇ Install App
            </button>
          )}
          {canAnnounce && (
            <NavLink to="/announcements" className="nav-link" style={{ display: 'none' }} aria-hidden="true" />
          )}
        </div>

        <button type="button" className="nav-link nav-logout" onClick={() => void logout()}>
          Logout
        </button>
        <button
          id="audioToggle"
          className="audio-dock"
          type="button"
          aria-label={muted ? 'Unmute background music' : 'Mute background music'}
          aria-pressed={!muted}
          title="Toggle background music"
          onClick={toggleMusic}
        >
          <span className="pixel-note" aria-hidden="true">♪</span>
          <span className="audio-toggle-label">Music</span>
        </button>
      </aside>

      {sidebarOpen && (
        <div
          id="sidebarBackdrop"
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="app-shell">
        <main id="main" className="main-content" aria-busy="false">
          {children}
        </main>
        <footer className="footer">
          <div className="footer-content">
            <p>© 2026 DIGITS Organization — QR Attendance System</p>
          </div>
        </footer>
      </div>

      {offline && (
        <div id="offlineBanner" className="offline-banner" role="status">
          📴 Offline — scans will be queued locally
        </div>
      )}
      <div id="toastRegion" className="toast-region" aria-live="polite" aria-atomic="true" />
    </>
  )
}
