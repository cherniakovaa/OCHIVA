import { type FormEvent } from 'react'
import { Link } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function RegisterPage() {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // Rejestracja jest na razie tylko widokiem frontendowym, bez tworzenia konta.
    event.preventDefault()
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
        <p className="auth-intro">Wypełnij dane, aby dołączyć do swojego zespołu.</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="register-username">Nazwa użytkownika</label>
          <input
            id="register-username"
            name="username"
            type="text"
            autoComplete="username"
            placeholder="Wpisz nazwę użytkownika"
            required
          />

          <label htmlFor="register-email">Adres e-mail</label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Wpisz adres e-mail"
            required
          />

          <label htmlFor="register-password">Hasło</label>
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder="Utwórz hasło"
            required
          />

          <button className="button button-primary auth-submit" type="submit">
            Zarejestruj się
          </button>
        </form>

        <p className="auth-switch">
          Masz już konto? <Link to="/login">Zaloguj się</Link>
        </p>
      </section>
    </main>
  )
}
