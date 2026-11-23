import { Link } from 'react-router'
import ochivaLogo from '../../assets/ochiva-logo.png'

export default function Header() {
  return (
    <header className="site-header" id="top">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </Link>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#funkcje">Features</a>
          <a href="#o-systemie">About</a>
        </nav>
        <div className="header-actions">
          <Link className="button button-outline button-small" to="/register">Sign up</Link>
          <Link className="button button-primary button-small" to="/login">Log in</Link>
        </div>
      </div>
    </header>
  )
}
