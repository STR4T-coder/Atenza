import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  canAccessAdminPanel,
  canUseOfficerTools,
  fullName,
  isRepresentativeOnly,
  isSuperAdmin,
} from '../lib/types'

import { Archive, Bell, Building2, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Download,
  LayoutDashboard, LogOut, Megaphone, Menu, PanelLeft, QrCode, ScanLine, Settings, ShieldCheck,
  UserRoundCog, Volume2, VolumeOff, Wallet, X } from 'lucide-react'
import { GuestBrand } from './PublicLayout'
import ThemeToggle from './ThemeToggle'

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

// Route changes remount this layout. Reuse only the current profile's display data.
const badges = new WeakMap<object, { value: number; checked: number }>()
const organizationLists = new WeakMap<object, { rows: OrgOption[]; expires: number }>()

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
    return window.localStorage.getItem(BGM_KEY) !== 'false'
  })
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null)
  const [isIos, setIsIos] = useState(false)
  const [offline, setOffline] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const startedRef = useRef(false)

  // Spread periodic requests out after a group signs in at the same time.
  useEffect(() => {
    setUnread(0)
    if (!profile) return
    const pid = profile.id
    const orgId = profile.org_id
    let active = true
    let busy = false
    const badge = badges.get(profile) ?? { value: 0, checked: 0 }
    badges.set(profile, badge)
    setUnread(badge.value)
    let timer: number | undefined
    function schedule() {
      window.clearTimeout(timer)
      if (!active || document.hidden || !navigator.onLine || busy) return
      const delay = Math.max(0, badge.checked + 60_000 - Date.now())
      timer = window.setTimeout(count, delay + (badge.checked ? Math.random() * 5000 : 0))
    }
    async function count() {
      if (!active || document.hidden || !navigator.onLine || busy) return
      busy = true
      const checked = Date.now()
      try {
        const { count, error } = await supabase.from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('org_id', orgId).eq('user_id', pid).eq('is_read', 0)
        if (active) {
          badge.checked = checked
          if (!error) {
            badge.value = count ?? 0
            setUnread(badge.value)
          }
        }
      } finally {
        busy = false
        schedule()
      }
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('online', schedule)
    window.addEventListener('offline', schedule)
    window.addEventListener('atenza:notifications-read', count)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('online', schedule)
      window.removeEventListener('offline', schedule)
      window.removeEventListener('atenza:notifications-read', count)
    }
  }, [profile])

  // -- organization switcher (legacy base.html only shows it for multi-org users)
  useEffect(() => {
    if (!profile) {
      setOrgs([])
      setCurrentOrgId(null)
      return
    }
    let active = true
    void (async () => {
      const cached = organizationLists.get(profile)
      let rows: OrgOption[]
      if (cached && cached.expires > Date.now()) {
        rows = cached.rows
      } else {
        const { data, error } = await supabase.rpc('list_my_organizations')
        if (!active || error || !Array.isArray(data)) return
        rows = data as OrgOption[]
        organizationLists.set(profile, { rows, expires: Date.now() + 60_000 })
      }
      setOrgs(rows)
      setCurrentOrgId(rows.find((o) => o.current)?.id ?? rows[0]?.id ?? null)
    })()
    return () => {
      active = false
    }
  }, [profile])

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

  useEffect(() => {
    if (!sidebarOpen) { return }
    const desktop = window.matchMedia('(min-width: 901px)')
    const trigger = document.getElementById('navToggle')
    const close = () => setSidebarOpen(false)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { close() }
    }
    document.getElementById('sidebarClose')?.focus()
    desktop.addEventListener('change', close)
    document.addEventListener('keydown', onKey)
    return () => {
      desktop.removeEventListener('change', close)
      document.removeEventListener('keydown', onKey)
      trigger?.focus({ preventScroll: true })
    }
  }, [sidebarOpen])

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
      if (!el.muted) el.play().catch(() => undefined)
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
    const error = await signOut()
    if (error) {
      window.alert(error)
      return
    }
    navigate('/login', { replace: true })
  }

  const representativeOnly = isRepresentativeOnly(profile, roles)
  const isOfficer = canUseOfficerTools(profile, roles)
  const canAccessAdmin = canAccessAdminPanel(profile, roles)
  const superAdmin = isSuperAdmin(profile)
  const repMode = (typeof window !== 'undefined' && localStorage.getItem('repMode')) || 'officer'
  const accessLabel = canAccessAdmin ? 'ADMIN' : isOfficer ? 'OFFICER' : representativeOnly ? 'REPRESENTATIVE' : 'STUDENT'
  const currentOrgName = orgs.find((o) => o.id === currentOrgId)?.name

  return (
    <>
      <a href="#main" className="skip-link" inert={sidebarOpen}>
        Skip to main content
      </a>
      <audio ref={audioRef} src={BGM_SRC} preload="none" loop />

      <nav className="navbar" aria-label="Primary" inert={sidebarOpen}>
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
            <Menu />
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
            <PanelLeft />
          </button>
          <div className="nav-context">{currentOrgName || 'DIGITS'} <span>/ Attendance</span></div>
          <div className="nav-date"><CalendarDays />{new Date().toLocaleDateString('en-PH', {weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'Asia/Manila'})}</div>
          <div className="nav-tools">
            <ThemeToggle />
            <NavLink to="/notifications" className="nav-tool" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
              <Bell />
              {unread > 0 && <span className="nav-badge officer">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          </div>
        </div>
      </nav>

      <aside
        id="primaryMenu"
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen || undefined}
        className={`sidebar${sidebarOpen ? ' is-open' : ''}`}
        aria-label="Application navigation"
      >
        <div className="sidebar-brand">
          <GuestBrand />
          <button
            id="sidebarClose"
            className="sidebar-close"
            type="button"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          >
            <X />
          </button>
        </div>

        <div className="sidebar-profile">
          <span className="avatar">{profile?.photo ? <img src={profile.photo} alt="" loading="lazy" decoding="async" /> : `${profile?.first_name?.[0] ?? ''}${profile?.last_name?.[0] ?? ''}`}</span>
          <div><strong>{fullName(profile)}</strong><small>{roles.join(', ') || accessLabel.toLowerCase()}</small></div>
        </div>

        <div className="nav-menu">
          <span className="nav-group">Workspace</span>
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
              <NavLink to="/scan" className="nav-link"><ScanLine />Scan</NavLink>
              {repMode === 'student' && (
                <>
                  <NavLink to="/" end className="nav-link"><LayoutDashboard />Dashboard</NavLink>
                  <NavLink to="/announcements" className="nav-link"><Megaphone />Announcements</NavLink>
                  <NavLink to="/my-qr" className="nav-link"><QrCode />My QR code</NavLink>
                </>
              )}
            </>
          ) : (
            <>
              <NavLink to="/" end className="nav-link"><LayoutDashboard />Dashboard</NavLink>
              <NavLink to="/my-qr" className="nav-link"><QrCode />My QR code</NavLink>
              {isOfficer && <NavLink to="/scan" className="nav-link"><ScanLine />Scan</NavLink>}
              {isOfficer && <NavLink to="/offline#reviews" className="nav-link"><ClipboardCheck />Scan Reviews</NavLink>}
              <NavLink to="/announcements" className="nav-link"><Megaphone />Announcements</NavLink>
            </>
          )}

          {isOfficer && (
            <>
              <span className="nav-group">Management</span>
              <NavLink to="/officer" className="nav-link"><UserRoundCog />Officer hub</NavLink>
              <NavLink to="/analytics" className="nav-link"><ChartNoAxesCombined />Analytics</NavLink>
              <NavLink to="/archive" className="nav-link"><Archive />Archive</NavLink>
            </>
          )}
          {import.meta.env.VITE_FINANCE_FOUNDATIONS === 'true' && (
            <NavLink to="/finance" className="nav-link"><Wallet />Finance</NavLink>
          )}
          <NavLink to="/sanctions" className="nav-link"><Wallet />Sanctions</NavLink>
          <NavLink to="/settings" className="nav-link"><Settings />Settings</NavLink>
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
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {canAccessAdmin && (
            <NavLink to="/admin" className="nav-link"><ShieldCheck />Admin</NavLink>
          )}
          {superAdmin && (
            <NavLink to="/super-admin" className="nav-link"><Building2 />Super Admin</NavLink>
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
              <Download /> Install app
            </button>
          )}
        </div>

        <button type="button" className="nav-link nav-logout" onClick={() => void logout()}>
          <LogOut /> Sign out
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
          {muted ? <VolumeOff /> : <Volume2 />}
        </button>
      </aside>

      {sidebarOpen && (
        <div
          id="sidebarBackdrop"
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="app-shell" inert={sidebarOpen}>
        <main id="main" tabIndex={-1} className="main-content">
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
          Offline — scans will be queued locally
        </div>
      )}
      <div id="toastRegion" className="toast-region" aria-live="polite" aria-atomic="true" />
    </>
  )
}
