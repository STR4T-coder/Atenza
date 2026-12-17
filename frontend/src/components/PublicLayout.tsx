import { Link, NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'
import ThemeToggle from './ThemeToggle'

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <nav className="navbar" aria-label="Primary">
        <div className="nav-container">
          <GuestBrand />
          <div className="nav-guest-actions">
            <ThemeToggle />
            <NavLink to="/login" className="nav-link">Sign in</NavLink>
            <NavLink to="/register-email" className="btn btn-primary">Register</NavLink>
          </div>
        </div>
      </nav>
      <div className="app-shell">
        <main id="main" tabIndex={-1} className="main-content">
          {children}
        </main>
        <footer className="footer">
          <div className="footer-content">
            <p>© 2026 DIGITS Organization — QR Attendance System</p>
          </div>
        </footer>
      </div>
    </>
  )
}

export function GuestBrand() {
  return (
    <Link to="/" className="nav-brand" aria-label="Atenza home">
      <span className="brand-logo" aria-hidden="true">
        <img src="/atenza.svg" alt="" />
      </span>
      <span className="brand-text">Atenza</span>
    </Link>
  )
}
