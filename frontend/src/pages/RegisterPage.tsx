import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function RegisterPage() {
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      const response = await fetch('http://localhost:8000/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.detail || 'Nie udało się utworzyć konta')
      }

      navigate('/onboarding')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Wystąpił nieoczekiwany błąd')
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

      <section className="auth-card" aria-labelledby="register-title">
        <span className="eyebrow">DOŁĄCZ DO OCHIVA</span>
        <h1 id="register-title">Utwórz konto</h1>
        <p className="auth-intro">Wypełnij wszystkie pola, aby przejść do konfiguracji konta.</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          {error && <p className="auth-error" role="alert">{error}</p>}

          <label htmlFor="register-username">
            Nazwa użytkownika <span className="required-mark" aria-hidden="true">*</span>
          </label>
          <input
            id="register-username"
            name="username"
            type="text"
            autoComplete="username"
            placeholder="Wpisz nazwę użytkownika"
            value={username}
            onChange={(event) => setUsername(event.currentTarget.value)}
            required
          />

          <label htmlFor="register-email">
            Adres e-mail <span className="required-mark" aria-hidden="true">*</span>
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Wpisz adres e-mail"
            value={email}
            onChange={(event) => setEmail(event.currentTarget.value)}
            required
          />

          <label htmlFor="register-password">
            Hasło <span className="required-mark" aria-hidden="true">*</span>
          </label>
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="Utwórz hasło"
            value={password}
            onChange={(event) => setPassword(event.currentTarget.value)}
            required
          />

          <button className="button button-primary auth-submit" type="submit" disabled={isLoading}>
            {isLoading ? 'Tworzenie konta...' : 'Zarejestruj się'}
          </button>
        </form>

        <p className="auth-switch">
          Masz już konto? <Link to="/login">Zaloguj się</Link>
        </p>
      </section>
    </main>
  )
}
