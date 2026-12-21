import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Route -> browser title. Login, register and link-profile render outside
// <Layout>, so this lives next to <Routes> instead of inside the layout.
const TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/login': 'Sign in',
  '/signin': 'Sign in',
  '/register': 'Create account',
  '/register-email': 'Create account',
  '/reset-password': 'Reset password',
  '/link-profile': 'Link account',
  '/settings': 'Settings',
  '/officer': 'Officer dashboard',
  '/events': 'Events',
  '/scan': 'Scan QR',
  '/my-qr': 'My QR code',
  '/generate-qr': 'My QR code',
  '/announcements': 'Announcements',
  '/notifications': 'Notifications',
  '/analytics': 'Analytics',
  '/offline': 'Scan Reviews',
  '/archive': 'Archive',
  '/sanctions': 'Sanctions',
  '/finance': 'Finance',
  '/bulk-import': 'Bulk import',
  '/dashboard-picker': 'Choose dashboard',
  '/admin': 'Admin panel',
  '/admin/officers': 'Manage officers',
  '/super-admin': 'Super admin',
}

/**
 * Keeps `document.title` in sync with the route (WCAG 2.4.2). Without it every
 * page, history entry and screen-reader announcement was "DIGITS Attendance",
 * so tabs and bookmarks could not tell one page from another.
 */
export default function RouteTitle() {
  const { pathname } = useLocation()

  useEffect(() => {
    const page = pathname.startsWith('/events/')
      ? 'Event details'
      : pathname.startsWith('/super-admin/org/')
        ? 'Organization'
        : TITLES[pathname]
    document.title = page ? `${page} · DIGITS Attendance` : 'DIGITS Attendance'
  }, [pathname])

  return null
}
