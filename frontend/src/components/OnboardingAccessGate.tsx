import { Link, Outlet, useLocation } from 'react-router'
import AuthRedirect from '../features/auth/AuthRedirect'
import { needsOnboarding, useAuthSession } from '../features/auth/AuthSession'

export default function OnboardingAccessGate({ allowOnboarding = false }: { allowOnboarding?: boolean }) {
  const { session, signOut } = useAuthSession()
  const { state } = useLocation()

  if (session.status === 'checking') return <main role="status">Checking your account...</main>
  if (session.status === 'anonymous') return <AuthRedirect to="/login" />
  if (session.status === 'error') {
    return <main><p role="alert">{session.message}</p><Link to="/login" onClick={signOut}>Go to login</Link></main>
  }
  if (!allowOnboarding && needsOnboarding(session.user)) return <AuthRedirect to="/onboarding" state={state} />
  return <Outlet key={session.token} />
}
