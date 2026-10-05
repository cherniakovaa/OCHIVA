import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function LoginPage() {
  const navigate = useNavigate()

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setError('')
    setIsLoading(true)

    try {
      const response = await fetch('http://localhost:8000/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifier,
          password,
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.detail || 'Nie udało się zalogować')
      }

      const data = await response.json()

      localStorage.setItem('access_token', data.access_token)

      navigate('/')
    } catch (error) {
      if (error instanceof Error) {
        setError(error.message)
      } else {
        setError('Wystąpił nieoczekiwany błąd')
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-page-top">
        <Link className="brand" to="/" aria-label="OCHIVA — strona główna">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
      </div>

      <section className="auth-card" aria-labelledby="login-title">
        <span className="eyebrow">WITAJ PONOWNIE</span>
        <h1 id="login-title">Zaloguj się do OCHIVA</h1>
        <p className="auth-intro">
          Wprowadź dane, aby przejść do swojego konta.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {error && <p className="auth-error">{error}</p>}

          <label htmlFor="login-identifier">
            E-mail lub nazwa użytkownika
          </label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            placeholder="E-mail lub nazwa użytkownika"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
          />

          <label htmlFor="login-password">Hasło</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Wpisz hasło"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          <button
            className="button button-primary auth-submit"
            type="submit"
            disabled={isLoading}
          >
            {isLoading ? 'Logowanie...' : 'Zaloguj się'}
          </button>
        </form>

        <p className="auth-switch">
          Nie masz konta? <Link to="/register">Zarejestruj się teraz</Link>
        </p>
      </section>
    </main>
  )
}