import { Link } from 'react-router'
import platformPreview from '../../assets/platform-preview.png'

export default function HeroSection() {
  return (
    <section className="hero" id="o-systemie">
      <div className="hero-inner">
        <div className="hero-copy">
          <span className="eyebrow"><span className="eyebrow-dot" /> PRZESTRZEŃ DLA ZESPOŁÓW IT</span>
          <h1>Zarządzaj projektami.<br />Komunikuj się.<br /><span>Pracuj efektywniej.</span></h1>
          <p className="hero-description">Jedno miejsce do zarządzania projektami, zadaniami, spotkaniami i komunikacją zespołu IT.</p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/login">Zaloguj się <span aria-hidden="true">↗</span></Link>
            <a className="text-link" href="#funkcje">Poznaj funkcje <span aria-hidden="true">↓</span></a>
          </div>
        </div>

        <div className="product-visual">
          <img
            className="product-preview-image"
            src={platformPreview}
            alt="Podgląd platformy OCHIVA: czas pracy, zadania zespołu i postęp ich realizacji."
          />
        </div>
      </div>
    </section>
  )
}
