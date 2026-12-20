import { showApiFieldFeedback } from '../components/feedback/formValidation'
import { Feedback } from '../components/feedback/Notifications'
import ValidatedForm from '../components/feedback/ValidatedForm'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { registerAccount, registerWithInvitation } from '../api/users'
import useAuthRequest from '../features/auth/useAuthRequest'
import { invitationAuthUrl, useInvitation, verificationUrl } from './InvitationPage'

type RegisterField = 'first_name' | 'last_name' | 'username' | 'email' | 'password'
type FieldErrors = Partial<Record<RegisterField, string>>

function validateUsername(value: string) {
  if (!value) return 'Username is required.'
  if (value.length < 3 || value.length > 30) return 'Username must be between 3 and 30 characters.'
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return 'Username may contain only letters, numbers, underscores, and hyphens.'
  return ''
}

function validateEmail(value: string) {
  if (!value) return 'Email is required.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return 'Enter a valid email address.'
  return ''
}

function validatePassword(value: string) {
  if (!value) return 'Password is required.'
  if (value.length < 8) return 'Password must contain at least 8 characters.'
  if (value.includes(' ')) return 'Password must not contain spaces.'
  if (!/[A-Z]/.test(value)) return 'Password must contain an uppercase letter.'
  if (!/[a-z]/.test(value)) return 'Password must contain a lowercase letter.'
  if (!/[0-9]/.test(value)) return 'Password must contain a number.'
  if (!/[^A-Za-z0-9]/.test(value)) return 'Password must contain a special character.'
  return ''
}

export default function RegisterPage() {
  const navigate = useNavigate()
  const invitation = useInvitation()
  const beginRequest = useAuthRequest()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [username, setUsername] = useState('')
  const [accountEmail, setEmail] = useState('')
  const email = invitation?.email ?? accountEmail
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  function updateFieldError(field: RegisterField, value: string) {
    const validators = {
      first_name: (value: string) => value.trim() ? '' : 'First name is required.',
      last_name: (value: string) => value.trim() ? '' : 'Last name is required.',
      username: validateUsername,
      email: validateEmail,
      password: validatePassword,
    }
    const message = validators[field](value)
    setFieldErrors((current) => ({ ...current, [field]: message || undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) return
    const form = event.currentTarget

    const nextErrors: FieldErrors = {
      first_name: firstName.trim() ? undefined : 'First name is required.',
      last_name: lastName.trim() ? undefined : 'Last name is required.',
      username: validateUsername(username),
      email: validateEmail(email),
      password: validatePassword(password),
    }
    setFieldErrors(nextErrors)
    setError('')
    const invalid = Object.entries(nextErrors).find(([, message]) => message)?.[0]
    if (invalid) {
      ;(form.elements.namedItem(invalid) as HTMLElement | null)?.focus()
      return
    }

    const signal = beginRequest()
    setIsLoading(true)
    try {
      const account = { first_name: firstName.trim(), last_name: lastName.trim(), username, email, password }
      const result = invitation
        ? await registerWithInvitation({ ...account, token: invitation.token }, signal)
        : await registerAccount(account, signal)
      if (signal.aborted) return
      const resendUntil = Date.now() + result.resend_after_seconds * 1000
      navigate(verificationUrl(result.email, resendUntil, invitation?.token, !result.email_sent), { replace: true })
    } catch (requestError) {
      if (signal.aborted) return
      if (showApiFieldFeedback(form, requestError)) return
      const message = requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.'
      if (message === 'Email already registered') {
        setFieldErrors({ email: 'This email is already in use.' })
        ;(form.elements.namedItem('email') as HTMLElement | null)?.focus()
        return
      }
      if (message === 'Username already registered') {
        setFieldErrors({ username: 'This username is already taken.' })
        ;(form.elements.namedItem('username') as HTMLElement | null)?.focus()
        return
      }
      setError(message)
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      <section className="auth-card" aria-labelledby="register-title">
        <span className="eyebrow">JOIN OCHIVA</span>
        <h1 id="register-title">Create your account</h1>
        <p className="auth-intro">
          {invitation ? <>Create your account to join <strong>{invitation.workspace_name}</strong>.</> : 'Fill in your details to set up your account.'}
        </p>

        <ValidatedForm className="auth-form" onSubmit={handleSubmit}>
          {error && <div data-testid="register-error"><Feedback>{error}</Feedback></div>}

          <div className="auth-field">
            <label htmlFor="register-first-name">First name <span className="required-mark" aria-hidden="true">*</span></label>
            <input id="register-first-name" name="first_name" autoComplete="given-name" value={firstName} onChange={(event) => { setFirstName(event.currentTarget.value); updateFieldError('first_name', event.currentTarget.value) }} aria-invalid={Boolean(fieldErrors.first_name)} required />
            {fieldErrors.first_name && <p className="field-error" role="alert">{fieldErrors.first_name}</p>}
          </div>
          <div className="auth-field">
            <label htmlFor="register-last-name">Last name <span className="required-mark" aria-hidden="true">*</span></label>
            <input id="register-last-name" name="last_name" autoComplete="family-name" value={lastName} onChange={(event) => { setLastName(event.currentTarget.value); updateFieldError('last_name', event.currentTarget.value) }} aria-invalid={Boolean(fieldErrors.last_name)} required />
            {fieldErrors.last_name && <p className="field-error" role="alert">{fieldErrors.last_name}</p>}
          </div>

          <div className="auth-field">
            <label htmlFor="register-username">
              Username <span className="required-mark" aria-hidden="true">*</span>
            </label>
            <input
              id="register-username"
              name="username"
              type="text"
              autoComplete="username"
              placeholder="Choose a username"
              value={username}
              onChange={(event) => {
                setUsername(event.currentTarget.value)
                updateFieldError('username', event.currentTarget.value)
                setError('')
              }}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={fieldErrors.username ? 'register-username-error' : undefined}
              required
            />
            {fieldErrors.username && (
              <p id="register-username-error" className="field-error" role="alert">{fieldErrors.username}</p>
            )}
          </div>

          <div className="auth-field">
            <label htmlFor="register-email">
              Email <span className="required-mark" aria-hidden="true">*</span>
            </label>
            <input
              id="register-email"
              data-testid="register-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              readOnly={Boolean(invitation)}
              onChange={(event) => {
                setEmail(event.currentTarget.value)
                updateFieldError('email', event.currentTarget.value)
                setError('')
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
              required
            />
            {fieldErrors.email && (
              <p id="register-email-error" className="field-error" role="alert">{fieldErrors.email}</p>
            )}
          </div>

          <div className="auth-field">
            <label htmlFor="register-password">
              Password <span className="required-mark" aria-hidden="true">*</span>
            </label>
            <input
              id="register-password"
              data-testid="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder="Create a password"
              value={password}
              onChange={(event) => {
                setPassword(event.currentTarget.value)
                updateFieldError('password', event.currentTarget.value)
                setError('')
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'register-password-error' : undefined}
              required
            />
            {fieldErrors.password && (
              <p id="register-password-error" className="field-error" role="alert">{fieldErrors.password}</p>
            )}
          </div>

          <button className="button button-primary auth-submit" type="submit" disabled={isLoading} data-testid="register-submit">
            {isLoading ? 'Creating account...' : 'Sign up'}
          </button>
        </ValidatedForm>

        <p className="auth-switch">
          Already have an account? <Link to={invitationAuthUrl('/login', invitation?.token)} data-testid="register-login-link">Log in</Link>
        </p>
      </section>
    </main>
  )
}
