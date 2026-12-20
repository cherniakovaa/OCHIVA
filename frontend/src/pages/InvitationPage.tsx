import { useEffect, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useMatch, useOutletContext } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, validateInvitation, workspacePositionLabel } from '../api/users'
import { Feedback } from '../components/feedback/Notifications'
import AuthRedirect from '../features/auth/AuthRedirect'
import { needsOnboarding, useAuthSession } from '../features/auth/AuthSession'

type Invitation = Awaited<ReturnType<typeof validateInvitation>> & { token: string }

export function useInvitation() {
  return useOutletContext<Invitation | null>()
}

export function invitationAuthUrl(path: '/login' | '/register', token?: string) {
  return token ? `${path}?invitationToken=${encodeURIComponent(token)}` : path
}

export function verificationUrl(email: string, resendUntil: number, token?: string, deliveryFailed = false) {
  const query = new URLSearchParams({ email, resendUntil: String(resendUntil) })
  if (token) query.set('invitationToken', token)
  if (deliveryFailed) query.set('deliveryFailed', '1')
  return `/verify-email?${query}`
}

function InvitationCard({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>
      <section className="auth-card" aria-labelledby="invite-title">
        <span className="eyebrow">WORKSPACE INVITATION</span>
        <h1 id="invite-title">Join OCHIVA</h1>
        {children}
      </section>
    </main>
  )
}

export default function InvitationPage() {
  const { search } = useLocation()
  const entry = useMatch('/invite/:token')
  const token = entry?.params.token ?? new URLSearchParams(search).get('invitationToken')

  return token
    ? <InvitationFlow key={token} token={token} entry={Boolean(entry)} />
    : <Outlet context={null} />
}

function InvitationFlow({ token, entry }: { token: string; entry: boolean }) {
  const { session, signOut } = useAuthSession()
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [validationError, setValidationError] = useState('')
  const [acceptRequested, setAcceptRequested] = useState(false)
  const [acceptance, setAcceptance] = useState<{ token: string; error?: string }>()
  const matchesInvitation = session.status === 'authenticated' && invitation
    && session.user.email.toLowerCase() === invitation.email.toLowerCase()
  const accessToken = matchesInvitation ? session.token : null
  const shouldAccept = entry || acceptRequested

  useEffect(() => {
    const controller = new AbortController()
    validateInvitation(token, controller.signal).then((result) => {
      if (!controller.signal.aborted) setInvitation({ ...result, token })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setValidationError(reason instanceof Error ? reason.message : 'This invitation is invalid or expired.')
      }
    })
    return () => controller.abort()
  }, [token])

  useEffect(() => {
    if (!accessToken || !shouldAccept) return

    const controller = new AbortController()
    acceptInvitation(token, accessToken, controller.signal).then(() => {
      if (!controller.signal.aborted) setAcceptance({ token: accessToken })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setAcceptance({
        token: accessToken,
        error: reason instanceof Error ? reason.message : 'Could not accept this invitation.',
      })
    })
    return () => controller.abort()
  }, [accessToken, shouldAccept, token])

  if (validationError) return <InvitationCard><Feedback>{validationError}</Feedback></InvitationCard>
  if (!invitation || session.status === 'checking') {
    return <InvitationCard><p className="auth-intro" role="status">Checking invitation…</p></InvitationCard>
  }

  if (session.status === 'anonymous') {
    if (entry) {
      const path = invitation.account_exists ? '/login' : '/register'
      return <AuthRedirect to={invitationAuthUrl(path, token)} />
    }
    return <Outlet context={invitation} />
  }

  const result = acceptance?.token === accessToken ? acceptance : undefined
  return <InvitationCard>
    <p className="auth-intro">
      You have been invited to <strong>{invitation.workspace_name}</strong> as {workspacePositionLabel(invitation)}.
    </p>
    {session.status === 'error' || !matchesInvitation ? <>
      <Feedback>{session.status === 'error' ? session.message : `Switch to ${invitation.email} to accept this invitation.`}</Feedback>
      <button className="button button-outline auth-submit" type="button" onClick={signOut}>Switch account</button>
    </> : !shouldAccept ? (
      <button className="button button-primary auth-submit" type="button" onClick={() => setAcceptRequested(true)}>Accept invitation</button>
    ) : !result ? (
      <p className="auth-intro" role="status">Accepting invitation…</p>
    ) : result.error ? (
      <Feedback>{result.error}</Feedback>
    ) : <>
      <Feedback variant="success">Invitation accepted. You are now a member of this Workspace.</Feedback>
      <Link className="button button-primary auth-submit" to={needsOnboarding(session.user) ? '/onboarding' : '/dashboard'}
        replace state={{ workspaceId: invitation.workspace_id }}>Go to OCHIVA</Link>
    </>}
  </InvitationCard>
}
