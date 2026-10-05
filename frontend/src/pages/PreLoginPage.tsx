import Header from '../components/prelogin/Header'
import HeroSection from '../components/prelogin/HeroSection'
import FeaturesSection from '../components/prelogin/FeaturesSection'
import ochivaLogo from '../assets/ochiva-logo.png'

export default function PreLoginPage() {
  return (
    <>
      <Header />
      <main>
        <HeroSection />
        <FeaturesSection />
      </main>
      <footer className="site-footer">
        <a className="brand footer-brand" href="#top" aria-label="OCHIVA — strona główna">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </a>
        <p>Projekty i komunikacja. W jednym miejscu.</p>
        <span>© 2026 OCHIVA</span>
      </footer>
    </>
  )
}
