import { type FormEvent } from 'react'
import { Link } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function LoginPage() {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Formularz jest na razie tylko frontendowym widokiem, bez logowania do backendu.
    event.preventDefault()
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
        <p className="auth-intro">Wprowadź dane, aby przejść do swojego konta.</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="login-identifier">E-mail lub nazwa użytkownika</label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            placeholder="E-mail lub nazwa użytkownika"
            required
          />

          <label htmlFor="login-password">Hasło</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Wpisz hasło"
            required
          />

          <button className="button button-primary auth-submit" type="submit">
            Zaloguj się
          </button>
        </form>

        <p className="auth-switch">
          Nie masz konta? <Link to="/register">Zarejestruj się teraz</Link>
        </p>
      </section>
    </main>
  )
}
