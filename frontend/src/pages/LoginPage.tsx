import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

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
      const response = await fetch('http://localhost:8000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      })

      if (!response.ok) {
        const message = 'Incorrect email, username, or password.'
        setFieldErrors({ identifier: message, password: message })
        throw new Error(message)
      }
      const data = await response.json()
      localStorage.setItem('access_token', data.access_token)
      navigate('/')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'An unexpected error occurred.')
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
        <p className="auth-intro">Enter your details to access your account.</p>
        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="auth-field">
            <label htmlFor="login-identifier">Email or username</label>
            <input id="login-identifier" name="identifier" type="text" autoComplete="username" placeholder="Enter your email or username" value={identifier} onChange={(event) => { setIdentifier(event.currentTarget.value); setFieldErrors((current) => ({ ...current, identifier: undefined })); setError('') }} aria-invalid={Boolean(fieldErrors.identifier)} aria-describedby={fieldErrors.identifier ? 'login-identifier-error' : undefined} required />
            {fieldErrors.identifier && <p id="login-identifier-error" className="field-error" role="alert">{fieldErrors.identifier}</p>}
          </div>
          <div className="auth-field">
            <label htmlFor="login-password">Password</label>
            <input id="login-password" name="password" type="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => { setPassword(event.currentTarget.value); setFieldErrors((current) => ({ ...current, password: undefined })); setError('') }} aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'login-password-error' : undefined} required />
            {fieldErrors.password && <p id="login-password-error" className="field-error" role="alert">{fieldErrors.password}</p>}
          </div>
          <button className="button button-primary auth-submit" type="submit" disabled={isLoading}>{isLoading ? 'Logging in...' : 'Log in'}</button>
        </form>
        <p className="auth-switch">Do not have an account? <Link to="/register">Create one</Link></p>
      </section>
    </main>
  )
}
