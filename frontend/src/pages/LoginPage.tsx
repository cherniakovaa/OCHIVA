import { type FormEvent, useEffect, useState } from 'react'
import { fetchApi, readApiError } from '../api/errors'
import { Feedback, useNotify } from '../components/feedback/Notifications'
import { showApiFieldFeedback } from '../components/feedback/formValidation'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation, getCurrentUser, resendAccountVerification, validateInvitation } from '../api/users'

type LoginField = 'identifier' | 'password'
type FieldErrors = Partial<Record<LoginField, string>>

export default function LoginPage() {
  const navigate = useNavigate()
  const invitationToken = new URLSearchParams(window.location.search).get('invitationToken') ?? ''
  const notify = useNotify()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [resendUntil, setResendUntil] = useState(0)
  const [invitationEmail, setInvitationEmail] = useState('')
  const [invitationWorkspaceId, setInvitationWorkspaceId] = useState<number | null>(null)
  const [invitationError, setInvitationError] = useState('')

  useEffect(() => {
    if (!invitationToken) return
    let cancelled = false
    validateInvitation(invitationToken).then((invitation) => {
      if (cancelled) return
      setInvitationEmail(invitation.email)
      setInvitationWorkspaceId(invitation.workspace_id)
      setIdentifier(invitation.email)
    }).catch((reason: unknown) => {
      if (!cancelled) setInvitationError(reason instanceof Error ? reason.message : 'This invitation is invalid or expired.')
    })
    return () => { cancelled = true }
  }, [invitationToken])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    setError('')
    if (invitationToken && (invitationError || !invitationEmail)) {
      setError(invitationError || 'Checking the invitation. Please try again.')
      return
    }

    const nextErrors: FieldErrors = {
      identifier: identifier ? '' : 'Email or username is required.',
      password: password ? '' : 'Password is required.',
    }
    setFieldErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    setIsLoading(true)
    try {
      const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
      const response = await fetchApi(`${apiBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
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

      const data = await response.json()
      if (invitationToken) {
        await acceptInvitation(invitationToken, data.access_token)
      }
      localStorage.setItem('access_token', data.access_token)
      const user = await getCurrentUser(data.access_token)
      navigate(user.onboarding_required && !user.onboarding_completed ? '/onboarding' : '/dashboard', {
        replace: true,
        state: invitationWorkspaceId ? { workspaceId: invitationWorkspaceId } : undefined,
      })
    } catch (requestError) {
      if (showApiFieldFeedback(form, requestError)) return
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      setIsLoading(false)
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
          {invitationError && <Feedback>{invitationError}</Feedback>}
          {error && <div data-testid="login-error"><Feedback>{error}</Feedback></div>}
          {error.toLowerCase().includes('verification') && <>
            <button className="button button-outline auth-submit" type="button" disabled={resendBusy || !identifier.includes('@')} onClick={() => void resendVerification()}>{resendBusy ? 'Sending…' : 'Resend verification code'}</button>
            {identifier.includes('@') && <Link className="auth-switch" to={`/verify-email?email=${encodeURIComponent(identifier.trim())}&resendUntil=${resendUntil}${invitationToken && invitationWorkspaceId ? `&invitationToken=${encodeURIComponent(invitationToken)}&workspaceId=${invitationWorkspaceId}` : ''}`}>Enter verification code</Link>}
          </>}

          <div className="auth-field">
            <label htmlFor="login-identifier">{invitationToken ? 'Invited email' : 'Email or username'}</label>
            <input
              id="login-identifier"
              data-testid="login-email"
              name="identifier"
              data-required-message="Enter your email or username."
              type="text"
              autoComplete="username"
              placeholder="Email or username"
              value={identifier}
              readOnly={Boolean(invitationToken)}
              disabled={Boolean(invitationToken && invitationError)}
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
          New here? <Link to="/register" data-testid="login-register-link">Create an account</Link>
        </p>
      </section>
    </main>
  )
}
