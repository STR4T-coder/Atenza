import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { canUseOfficerTools, fullName } from '../lib/types'
import { card, cardTitle, muted, pageTitle } from '../lib/ui'

export default function DashboardPickerPage() {
  const { profile, roles } = useAuth()
  const officer = canUseOfficerTools(profile, roles)

  return (
    <>
      <h1 className={pageTitle}>Choose dashboard</h1>
      <p className={muted}>Welcome, {fullName(profile)}. Which dashboard would you like to open?</p>
      <div className="grid gap-4 sm:grid-cols-2 mt-6">
        <Link to="/" className={card}>
          <h2 className={cardTitle}>Student dashboard</h2>
          <p className={muted}>Your attendance stats, events, QR codes, announcements and settings.</p>
        </Link>
        {officer && (
          <Link to="/officer" className={card}>
            <h2 className={cardTitle}>Officer dashboard</h2>
            <p className={muted}>Officer tools: scan attendance, analytics, reports.</p>
          </Link>
        )}
      </div>
      {!officer && <p className={muted}>Officer view unavailable — you have no officer role assigned.</p>}
    </>
  )
}
