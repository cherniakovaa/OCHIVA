import { type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function RegisterPage() {
  const navigate = useNavigate()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    // Run browser validation explicitly so the submit handler always gets a chance to route.
    if (!event.currentTarget.reportValidity()) return

    navigate('/onboarding')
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

        <form className="auth-form" noValidate onSubmit={handleSubmit}>
          <label htmlFor="register-username">
            Nazwa użytkownika <span className="required-mark" aria-hidden="true">*</span>
          </label>
          <input
            id="register-username"
            name="username"
            type="text"
            autoComplete="username"
            placeholder="Wpisz nazwę użytkownika"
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
