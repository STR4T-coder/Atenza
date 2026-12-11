import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canAccessAdminPanel, fullName, isAdmin } from '../lib/types'

export default function DashboardPickerPage() {
  const { profile, roles } = useAuth()
  const officerLike = isAdmin(profile) || roles.length > 0
  const fullAccess = canAccessAdminPanel(profile, roles)

  return (
    <div className="picker-container">
      <div className="picker-header">
        <div className="kicker">DIGITS Attendance</div>
        <h1>Welcome, {fullName(profile) || 'student'}</h1>
        <p className="welcome-text">Which dashboard would you like to open?</p>
      </div>

      <div className="picker-grid">
        <Link to="/" className="picker-card">
          <span className="picker-icon">🎓</span>
          <span className="picker-title">Student Dashboard</span>
          <span className="picker-desc">
            Your attendance stats, event schedules, QR codes, announcements and settings.
          </span>
          <span className="picker-cta">Open Student Dashboard →</span>
        </Link>

        {officerLike && (
          <Link to="/officer" className="picker-card picker-officer">
            <span className="picker-icon">👔</span>
            <span className="picker-title">Officer Dashboard</span>
            <span className="picker-desc">
              {fullAccess
                ? 'Full access — manage events, scan QR codes, announcements, analytics and reports.'
                : 'Officer tools — scan attendance and view reports.'}
            </span>
            <span className="picker-cta">Open Officer Dashboard →</span>
          </Link>
        )}
      </div>

      {!officerLike && (
        <p className="small muted" style={{ textAlign: 'center', marginTop: 16 }}>
          Officer view unavailable — you have no officer role assigned.
        </p>
      )}
    </div>
  )
}
