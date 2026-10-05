import { Link } from 'react-router'
import ochivaLogo from '../../assets/ochiva-logo.png'

export default function Header() {
  return (
    <header className="site-header" id="top">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="OCHIVA — strona główna">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
        <nav className="main-nav" aria-label="Nawigacja główna">
          <a href="#funkcje">Funkcje</a>
          <a href="#o-systemie">O systemie</a>
        </nav>
        <Link className="button button-small" to="/login">Zaloguj się <span aria-hidden="true">↗</span></Link>
      </div>
    </header>
  )
}
