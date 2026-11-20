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
        <a className="brand footer-brand" href="#top" aria-label="OCHIVA home">
          <img className="brand-image" src={ochivaLogo} alt="OCHIVA" />
        </a>
        <p>Projects and team chat. All in one place.</p>
        <span>© 2026 OCHIVA</span>
      </footer>
    </>
  )
}
