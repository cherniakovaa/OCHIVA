import { Link, useLocation } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

type DashboardLocationState = {
  workspaceName?: string
}

export default function DashboardPage() {
  const location = useLocation()
  const state = location.state as DashboardLocationState | null
  const workspaceName = state?.workspaceName?.trim() || 'Your workspace'

  return (
    <main className="auth-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      <section className="auth-card onboarding-card onboarding-complete" aria-labelledby="dashboard-title">
        <span className="eyebrow">WORKSPACE DASHBOARD</span>
        <h1 id="dashboard-title">{workspaceName}</h1>
        <p className="auth-intro">Your workspace is ready.</p>
      </section>
    </main>
  )
}
