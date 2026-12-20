import ValidatedForm from '../components/feedback/ValidatedForm'
import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, getCurrentUser, resendAccountVerification, verifyAccountEmail } from '../api/users'
import ResendCodeControl from '../components/ResendCodeControl'
import { Feedback, useNotify } from '../components/feedback/Notifications'
import { showApiFieldFeedback, showFieldFeedback } from '../components/feedback/formValidation'
import { ApiError } from '../api/errors'
import { needsOnboarding, useAuthSession } from '../features/auth/AuthSession'
import useAuthRequest from '../features/auth/useAuthRequest'
import { invitationAuthUrl, useInvitation } from './InvitationPage'

export default function EmailVerificationPage({ legacyChange = false }: { legacyChange?: boolean }) {
  const location = useLocation()
  const navigate = useNavigate()
  const notify = useNotify()
  const { signIn } = useAuthSession()
  const beginRequest = useAuthRequest()
  const invitation = useInvitation()
  const query = new URLSearchParams(location.search)
  const email = invitation?.email ?? query.get('email') ?? ''
  const deliveryFailed = query.get('deliveryFailed') === '1'
  const resendUntil = Number(query.get('resendUntil') ?? 0)
  const initialCooldownSeconds = Number.isFinite(resendUntil)
    ? Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000))
    : 0
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    if (busy || !email || code.length !== 6) return
    const signal = beginRequest()
    setBusy(true); setError('')
    try {
      const { access_token } = await verifyAccountEmail(email, code, signal)
      const user = await getCurrentUser(access_token, signal)
      if (invitation) await acceptInvitation(invitation.token, access_token, signal)
      if (signal.aborted) return
      signIn(access_token, user)
      notify({ variant: 'success', title: 'Email verified' })
      navigate(needsOnboarding(user) ? '/onboarding' : '/dashboard', {
        replace: true,
        state: invitation ? { workspaceId: invitation.workspace_id } : undefined,
      })
    } catch (reason) {
      if (signal.aborted) return
      if (showApiFieldFeedback(form, reason)) return
      if (reason instanceof ApiError && reason.status === 400 && showFieldFeedback(form, 'code', reason.message)) return
      setError(reason instanceof Error ? reason.message : 'Could not verify this code.')
    } finally { if (!signal.aborted) setBusy(false) }
  }

  async function resend(): Promise<number> {
    if (!email) return 0
    setError('')
    try {
      const result = await resendAccountVerification(email)
      notify({ variant: 'info', title: 'Verification email', message: result.message })
      return result.resend_after_seconds
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not resend the verification code.')
      return 0
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-top"><Link className="brand" to="/" aria-label="OCHIVA home"><img className="brand-image" src={ochivaLogo} alt="OCHIVA" /></Link></div>
      <section className="auth-card" aria-labelledby="verification-title">
        <span className="eyebrow">{legacyChange ? 'EMAIL CHANGE' : 'EMAIL VERIFICATION'}</span>
        <h1 id="verification-title">{legacyChange ? 'Request a new code' : 'Verify Your Email'}</h1>
        {legacyChange ? <>
          <p className="auth-intro">Email change links are no longer valid. Sign in with your current email address, then open Settings → My Account → Personal Information to request a new verification code.</p>
          <Link className="button button-primary auth-submit" to="/login">Go to log in</Link>
        </> : !email ? <>
          <Feedback>This verification request is missing the account email. Please register again or request a code from the login page.</Feedback>
          <Link className="button button-outline auth-submit" to="/register">Create an account</Link>
        </> : <>
          <p className="auth-intro">We've sent a 6-digit verification code to <strong>{email}</strong>.</p>
          {deliveryFailed && <Feedback variant="warning">The account was created, but the email could not be sent. Check the mail configuration and resend the code.</Feedback>}
          <ValidatedForm className="auth-form" onSubmit={(event) => void verify(event)}>
            {error && <Feedback>{error}</Feedback>}
            <label className="auth-field" htmlFor="verification-code"><span>6-digit code</span>
              <input
                id="verification-code"
                className="verification-code-input"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                data-pattern-message="Enter a six-digit code."
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))}
                aria-label="Six-digit verification code"
                required
              />
            </label>
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify Email'}</button>
          </ValidatedForm>
          <ResendCodeControl initialCooldownSeconds={initialCooldownSeconds} onResend={resend} />
          <p className="auth-switch"><Link to={invitationAuthUrl('/login', invitation?.token)}>Back to log in</Link></p>
        </>}
      </section>
    </main>
  )
}
