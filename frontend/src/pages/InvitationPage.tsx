import ValidatedForm from '../components/feedback/ValidatedForm'
import { Feedback } from '../components/feedback/Notifications'
import { showApiFieldFeedback } from '../components/feedback/formValidation'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, ApiError, getCurrentUser, registerWithInvitation, validateInvitation, workspacePositionLabel } from '../api/users'

type InvitationInfo = Awaited<ReturnType<typeof validateInvitation>>

export default function InvitationPage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [invitation, setInvitation] = useState<InvitationInfo | null>(null)
  const [username, setUsername] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [sessionActive, setSessionActive] = useState(false)
  const [requiresAccountSwitch, setRequiresAccountSwitch] = useState(false)
  const [continueToOnboarding, setContinueToOnboarding] = useState(false)

  useEffect(() => {
    let cancelled = false
    validateInvitation(token).then(async (result) => {
      if (cancelled) return
      setInvitation(result)
      const accessToken = localStorage.getItem('access_token')
      if (accessToken) {
        setSessionActive(true)
        try {
          await acceptInvitation(token, accessToken)
          const user = await getCurrentUser(accessToken)
          if (!cancelled) {
            setContinueToOnboarding(user.onboarding_required && !user.onboarding_completed)
            setMessage('Invitation accepted. You are now a member of this Workspace.')
          }
        } catch (requestError) {
          if (!cancelled) {
            setError(requestError instanceof Error ? requestError.message : 'Could not accept this invitation.')
            setRequiresAccountSwitch(requestError instanceof ApiError && requestError.status === 403 && requestError.message.toLowerCase().includes('invited'))
          }
        }
      }
    }).catch((requestError: unknown) => {
      if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'This invitation is invalid or expired.')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [token])

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (!invitation) return
    setBusy(true); setError('')
    try {
      const result = await registerWithInvitation({ username, first_name: firstName, last_name: lastName, email: invitation.email, password, token })
      const resendUntil = Date.now() + result.resend_after_seconds * 1000
      navigate(`/verify-email?email=${encodeURIComponent(result.email)}&invitationToken=${encodeURIComponent(token)}&workspaceId=${invitation.workspace_id}&resendUntil=${resendUntil}${result.email_sent ? '' : '&deliveryFailed=1'}`, { replace: true })
    } catch (requestError) {
      if (showApiFieldFeedback(form, requestError)) return
      setError(requestError instanceof ApiError ? requestError.message : 'Could not complete registration.')
    } finally { setBusy(false) }
  }

  const signInUrl = `/login?invitationToken=${encodeURIComponent(token)}`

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
        {loading && <p className="auth-intro">Checking invitation…</p>}
        {error && <Feedback>{error}</Feedback>}
        {requiresAccountSwitch && <button className="button button-outline auth-submit" type="button" onClick={() => { localStorage.removeItem('access_token'); navigate(signInUrl, { replace: true }) }}>Switch account</button>}
        {!loading && invitation && (
          <>
            <p className="auth-intro">
              You have been invited to <strong>{invitation.workspace_name}</strong> as {workspacePositionLabel(invitation)}.
            </p>
            {message ? (
              <>
                <Feedback variant="success">{message}</Feedback>
                <button
                  className="button button-primary auth-submit"
                  type="button"
                  onClick={() => navigate(continueToOnboarding ? '/onboarding' : '/dashboard', { replace: true, state: { workspaceId: invitation.workspace_id } })}
                >
                  Go to OCHIVA
                </button>
              </>
            ) : sessionActive ? null : (
              <ValidatedForm className="auth-form" onSubmit={(event) => void register(event)}>
                <div className="auth-field">
                  <label htmlFor="invite-email">Email</label>
                  <input id="invite-email" name="email" type="email" value={invitation.email} readOnly />
                </div>
                <div className="auth-field">
                  <label htmlFor="invite-first-name">First name</label>
                  <input id="invite-first-name" name="first_name" value={firstName} onChange={(event) => setFirstName(event.currentTarget.value)} maxLength={80} required autoComplete="given-name" />
                </div>
                <div className="auth-field">
                  <label htmlFor="invite-last-name">Last name</label>
                  <input id="invite-last-name" name="last_name" value={lastName} onChange={(event) => setLastName(event.currentTarget.value)} maxLength={80} required autoComplete="family-name" />
                </div>
                <div className="auth-field">
                  <label htmlFor="invite-username">Username</label>
                  <input id="invite-username" name="username" value={username} onChange={(event) => setUsername(event.currentTarget.value)} minLength={3} maxLength={30} pattern="[A-Za-z0-9_\-]+" data-pattern-message="Use letters, numbers, underscores, or hyphens." required autoComplete="username" />
                </div>
                <div className="auth-field">
                  <label htmlFor="invite-password">Password</label>
                  <input id="invite-password" name="password" type="password" value={password} onChange={(event) => setPassword(event.currentTarget.value)} minLength={8} required autoComplete="new-password" />
                  <small>Use at least 8 characters with uppercase, lowercase, number, and special character.</small>
                </div>
                <button className="button button-primary auth-submit" type="submit" disabled={busy}>
                  {busy ? 'Creating account…' : 'Create account and join'}
                </button>
                <p className="auth-switch">Already have an account? <Link to={signInUrl}>Sign in to accept</Link></p>
              </ValidatedForm>
            )}
          </>
        )}
      </section>
    </main>
  )
}
