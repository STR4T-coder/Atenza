import { ArrowRight, ChartNoAxesCombined, QrCode, ScanLine, UserRoundPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import PublicLayout from '../components/PublicLayout'

const steps = [
  { Icon: UserRoundPlus, title: 'Create your account', text: 'Register with your email and student ID.' },
  { Icon: QrCode, title: 'Get your QR code', text: 'Choose an event and save your personal code.' },
  { Icon: ScanLine, title: 'Check in and out', text: 'Show your code to an officer when you arrive and leave.' },
  { Icon: ChartNoAxesCombined, title: 'Track attendance', text: 'Review your sessions and see any missing scans.' },
]

export default function LandingPage() {
  return <PublicLayout>
    <section className="campus landing-hero">
      <div className="kicker">DIGITS Organization</div>
      <h1>Attendance,<br /><em>made simple.</em></h1>
      <p>Get your QR code, check in at campus events, and keep your attendance history in one place.</p>
      <div className="header-actions">
        <Link to="/login" className="btn btn-primary">Sign in <ArrowRight /></Link>
        <Link to="/register-email" className="btn btn-ghost">Create account</Link>
      </div>
    </section>
    <section className="steps" aria-label="How it works">
      {steps.map(({ Icon, title, text }) => <article key={title}>
        <span className="action-icon"><Icon /></span><h2>{title}</h2><p>{text}</p>
      </article>)}
    </section>
  </PublicLayout>
}
