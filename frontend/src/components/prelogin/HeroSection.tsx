import { Link } from 'react-router'
import platformPreview from '../../assets/platform-preview.png'

export default function HeroSection() {
  return (
    <section className="hero" id="o-systemie">
      <div className="hero-inner">
        <div className="hero-copy">
          <span className="eyebrow"><span className="eyebrow-dot" /> A BETTER SPACE FOR IT TEAMS</span>
          <h1>Build projects.<br />Stay in sync.<br /><span>Get more done.</span></h1>
          <p className="hero-description">One place for your projects, tasks, meetings, and team chats.</p>
          <div className="hero-actions">
            <Link className="button button-primary button-large" to="/login">Log in</Link>
            <a className="button button-outline button-large" href="#funkcje">
              Explore features <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>

        <div className="product-visual">
          <img
            className="product-preview-image"
            src={platformPreview}
            alt="OCHIVA preview showing team tasks and project progress."
          />
        </div>
      </div>
    </section>
  )
}
