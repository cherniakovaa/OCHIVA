import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'
import { acceptInvitation } from '../api/users'

type LoginField = 'identifier' | 'password'
type FieldErrors = Partial<Record<LoginField, string>>

export default function LoginPage() {
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    const nextErrors: FieldErrors = {
      identifier: identifier ? '' : 'Email or username is required.',
      password: password ? '' : 'Password is required.',
    }
    setFieldErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    setIsLoading(true)
    try {
      const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
      const response = await fetch(`${apiBaseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      })

      if (!response.ok) {
        const message = 'That email, username, or password doesn’t look right.'
        setFieldErrors({ identifier: message, password: message })
        throw new Error(message)
      }

      const data = await response.json()
      localStorage.setItem('access_token', data.access_token)
      const invitationToken = new URLSearchParams(window.location.search).get('invitationToken')
      if (invitationToken) {
        await acceptInvitation(invitationToken, data.access_token)
      }
      navigate('/dashboard', { replace: true })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      setIsLoading(false)
    }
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

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {error && <p className="auth-error" data-testid="login-error" role="alert">{error}</p>}

          <div className="auth-field">
            <label htmlFor="login-identifier">Email or username</label>
            <input
              id="login-identifier"
              data-testid="login-email"
              name="identifier"
              type="text"
              autoComplete="username"
              placeholder="Email or username"
              value={identifier}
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
        </form>

        <p className="auth-switch">
          New here? <Link to="/register" data-testid="login-register-link">Create an account</Link>
        </p>
      </section>
    </main>
  )
}
