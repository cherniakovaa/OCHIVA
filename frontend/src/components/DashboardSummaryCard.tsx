import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'

type Props = {
  label: string
  title: string
  className: string
  actions: { to: string; label: string }[]
  busy?: boolean
  children: ReactNode
}

export default function DashboardSummaryCard({ label, title, className, actions, busy, children }: Props) {
  const headingId = useId()
  return (
    <section className={`panel dashboard-summary-card ${className}`} aria-labelledby={headingId} aria-busy={busy}>
      <header className="dashboard-summary-heading">
        <span className="panel-kicker">{label}</span>
        <h2 id={headingId}>{title}</h2>
      </header>
      {children}
      <div className="dashboard-summary-actions">
        {actions.map(({ to, label: actionLabel }) => (
          <Link key={to} to={to}>
            {actionLabel}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h13M13 6l6 6-6 6" />
            </svg>
          </Link>
        ))}
      </div>
    </section>
  )
}

export function DashboardSummaryStats({ metrics }: { metrics: [label: string, value: string | number][] }) {
  return (
    <dl className="dashboard-summary-stats">
      {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}
