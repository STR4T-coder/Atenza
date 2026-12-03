import { Link } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'

/** Port of `templates/index.html` (public landing page). */
export default function LandingPage() {
  return (
    <PublicLayout>
      <div className="landing-container">
        <div className="hero-section">
          <div className="hero-content">
            <div className="hero-logo">
              <img
                src="/img/digits_logo.png"
                alt="DIGITS Logo"
                onError={(event) => {
                  const img = event.currentTarget
                  img.style.display = 'none'
                  const fallback = document.getElementById('heroFallback')
                  if (fallback) fallback.style.display = 'block'
                }}
              />
              <span id="heroFallback" style={{ display: 'none', fontSize: 80 }}>🎓</span>
            </div>
            <h1>DIGIFOX</h1>
            <p className="hero-subtitle">ATTENDANCE, REIMAGINED</p>
            <p className="hero-description">
              The official QR Code Attendance System for DIGITS Organization
            </p>
            <div className="hero-actions">
              <Link to="/register-email" className="btn btn-primary">Register Now</Link>
              <Link to="/login" className="btn btn-outline">Login</Link>
            </div>
          </div>
        </div>

        <div className="features-section">
          <h2>How It Works</h2>
          <div className="features-grid">
            <div className="feature-card">
              <div className="feature-icon">📝</div>
              <h3>Register</h3>
              <p>Create your account with your student ID and email</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">🎫</div>
              <h3>Generate QR</h3>
              <p>Get your unique QR code for each event</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">📷</div>
              <h3>Scan &amp; Verify</h3>
              <p>Officers scan your QR to record attendance</p>
            </div>
            <div className="feature-card">
              <div className="feature-icon">📊</div>
              <h3>Track Progress</h3>
              <p>View your attendance history and statistics</p>
            </div>
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
