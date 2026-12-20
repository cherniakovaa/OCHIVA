import { type FormEvent, useState } from 'react'
import { fetchApi, readApiError } from '../api/errors'
import { Feedback, useNotify } from '../components/feedback/Notifications'
import { showApiFieldFeedback } from '../components/feedback/formValidation'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, getCurrentUser, resendAccountVerification } from '../api/users'
import { needsOnboarding, useAuthSession } from '../features/auth/AuthSession'
import useAuthRequest from '../features/auth/useAuthRequest'
import { invitationAuthUrl, useInvitation, verificationUrl } from './InvitationPage'

type LoginField = 'identifier' | 'password'
type FieldErrors = Partial<Record<LoginField, string>>

export default function LoginPage() {
  const navigate = useNavigate()
  const invitation = useInvitation()
  const { signIn } = useAuthSession()
  const beginRequest = useAuthRequest()
  const notify = useNotify()
  const [loginIdentifier, setIdentifier] = useState('')
  const identifier = invitation?.email ?? loginIdentifier
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [resendUntil, setResendUntil] = useState(0)
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) return
    const form = event.currentTarget
    setError('')

    const nextErrors: FieldErrors = {
      identifier: identifier ? '' : 'Email or username is required.',
      password: password ? '' : 'Password is required.',
    }
    setFieldErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    const signal = beginRequest()
    setIsLoading(true)
    try {
      const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
      const response = await fetchApi(`${apiBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
        signal,
      })

      if (!response.ok) {
        const failure = await readApiError(response)
        const detail = failure.message
        if (response.status === 403 && detail.toLowerCase().includes('verification')) {
          setError(detail)
          setFieldErrors({})
          return
        }
        const message = 'That email, username, or password doesn’t look right.'
        setFieldErrors({ identifier: message, password: message })
        throw new Error(message)
      }

      const { access_token } = await response.json()
      const user = await getCurrentUser(access_token, signal)
      if (invitation) await acceptInvitation(invitation.token, access_token, signal)
      if (signal.aborted) return
      signIn(access_token, user)
      navigate(needsOnboarding(user) ? '/onboarding' : '/dashboard', {
        replace: true,
        state: invitation ? { workspaceId: invitation.workspace_id } : undefined,
      })
    } catch (requestError) {
      if (signal.aborted) return
      if (showApiFieldFeedback(form, requestError)) return
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }

  async function resendVerification() {
    setResendBusy(true)
    try {
      const result = await resendAccountVerification(identifier.trim())
      notify({ variant: 'info', title: 'Verification email', message: result.message })
      setResendUntil(Date.now() + result.resend_after_seconds * 1000)
    } catch (reason) {
      notify({ variant: 'error', title: 'Could not resend the verification email', message: reason instanceof Error ? reason.message : undefined })
    } finally { setResendBusy(false) }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      <section className="auth-card" aria-labelledby="login-title">
        <span className="eyebrow">WELCOME BACK</span>
        <h1 id="login-title">Log in to OCHIVA</h1>
        <p className="auth-intro">Enter your details to get back to your account.</p>

        <ValidatedForm className="auth-form" onSubmit={handleSubmit}>
          {error && <div data-testid="login-error"><Feedback>{error}</Feedback></div>}
          {error.toLowerCase().includes('verification') && <>
            <button className="button button-outline auth-submit" type="button" disabled={resendBusy || !identifier.includes('@')} onClick={() => void resendVerification()}>{resendBusy ? 'Sending…' : 'Resend verification code'}</button>
            {identifier.includes('@') && <Link className="auth-switch" to={verificationUrl(identifier.trim(), resendUntil, invitation?.token)}>Enter verification code</Link>}
          </>}

          <div className="auth-field">
            <label htmlFor="login-identifier">{invitation ? 'Invited email' : 'Email or username'}</label>
            <input
              id="login-identifier"
              data-testid="login-email"
              name="identifier"
              data-required-message="Enter your email or username."
              type="text"
              autoComplete="username"
              placeholder="Email or username"
              value={identifier}
              readOnly={Boolean(invitation)}
              onChange={(event) => {
                setIdentifier(event.currentTarget.value)
                setFieldErrors((current) => ({ ...current, identifier: undefined }))
                setError('')
              }}
              aria-invalid={Boolean(fieldErrors.identifier)}
              aria-describedby={fieldErrors.identifier ? 'login-identifier-error' : undefined}
              required
            />
            {fieldErrors.identifier && (
              <p id="login-identifier-error" className="field-error" role="alert">{fieldErrors.identifier}</p>
            )}
          </div>

          <div className="auth-field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              data-testid="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => {
                setPassword(event.currentTarget.value)
                setFieldErrors((current) => ({ ...current, password: undefined }))
                setError('')
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
              required
            />
            {fieldErrors.password && (
              <p id="login-password-error" className="field-error" role="alert">{fieldErrors.password}</p>
            )}
          </div>

          <button className="button button-primary auth-submit" type="submit" disabled={isLoading} data-testid="login-submit">
            {isLoading ? 'Logging in...' : 'Log in'}
          </button>
        </ValidatedForm>

        <p className="auth-switch">
          New here? <Link to={invitationAuthUrl('/register', invitation?.token)} data-testid="login-register-link">Create an account</Link>
        </p>
      </section>
    </main>
  )
}
