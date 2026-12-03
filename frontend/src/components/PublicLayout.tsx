import { Link, NavLink } from 'react-router-dom'
import type { ReactNode } from 'react'

/**
 * Guest chrome — the unauthenticated half of `templates/base.html`.
 * Renders the HUD navbar with Login/Register and the same footer as the app
 * shell, without the sidebar/music dock.
 */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <nav className="navbar" aria-label="Primary">
        <div className="nav-container">
          <div className="nav-context">DIGITS ATTENDANCE</div>
          <div className="nav-guest-actions">
            <NavLink to="/login" className="nav-link">Login</NavLink>
            <NavLink to="/register-email" className="nav-link nav-register">Register</NavLink>
          </div>
        </div>
      </nav>
      <div className="app-shell">
        <main id="main" className="main-content">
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
    <Link to="/" className="nav-brand" aria-label="DIGITS home">
      <span className="brand-logo" aria-hidden="true">
        <img src="/img/digits-nav-logo.svg" alt="" />
      </span>
      <span className="brand-text">DIGITS</span>
    </Link>
  )
}
