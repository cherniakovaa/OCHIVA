import { Link } from 'react-router'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function LoginPage() {
  return (
    <main className="login-page">
      <Link className="brand" to="/" aria-label="OCHIVA — strona główna">
        <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
      </Link>
      <section className="login-card" aria-labelledby="login-title">
        <span className="eyebrow">WITAJ PONOWNIE</span>
        <h1 id="login-title">Logowanie już wkrótce</h1>
        <p>Pracujemy nad tą częścią OCHIVA. Wróć na stronę główną, aby poznać funkcje systemu.</p>
        <Link className="button button-primary" to="/">Wróć na stronę główną</Link>
      </section>
    </main>
  )
}
