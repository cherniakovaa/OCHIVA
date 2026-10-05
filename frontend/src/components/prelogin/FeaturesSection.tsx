type FeatureIconName = 'projects' | 'tasks' | 'communication' | 'calendar'

const features: { number: string; title: string; description: string; icon: FeatureIconName; tone: string }[] = [
  {
    number: '01',
    title: 'Zarządzanie projektami',
    description: 'Organizuj projekty, porządkuj priorytety i śledź postępy zespołu.',
    icon: 'projects',
    tone: 'feature-mint',
  },
  {
    number: '02',
    title: 'Zadania i błędy',
    description: 'Planuj zadania, zapisuj zgłoszenia i kontroluj poprawki.',
    icon: 'tasks',
    tone: 'feature-lilac',
  },
  {
    number: '03',
    title: 'Komunikacja',
    description: 'Zachowaj kontekst rozmów i ustaleń blisko wspólnej pracy.',
    icon: 'communication',
    tone: 'feature-peach',
  },
  {
    number: '04',
    title: 'Kalendarz i spotkania',
    description: 'Planuj spotkania i miej terminy zespołu zawsze pod ręką.',
    icon: 'calendar',
    tone: 'feature-blue',
  },
]

function FeatureIcon({ name }: { name: FeatureIconName }) {
  const commonProps = {
    'aria-hidden': true as const,
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeWidth: 1.7,
    viewBox: '0 0 24 24',
  }

  switch (name) {
    case 'projects':
      return <svg {...commonProps}><path d="M3.5 7.5h6l2 2h9v9.5h-17z" /><path d="M3.5 7.5V5h6l2 2" /></svg>
    case 'tasks':
      return <svg {...commonProps}><rect x="5" y="4.5" width="14" height="16" rx="2" /><path d="M9 4.5v-1h6v1M8.5 11l1.5 1.5 3-3M15.5 12h1M8.5 16h8" /></svg>
    case 'communication':
      return <svg {...commonProps}><path d="M20 11.2a6.8 6.8 0 0 1-7 6.8H9l-4.8 2.5.9-4A6.7 6.7 0 0 1 4 12a6.9 6.9 0 0 1 7-6.8" /><path d="M13 5.2a6.8 6.8 0 1 1 5 11.7" /><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" /></svg>
    case 'calendar':
      return <svg {...commonProps}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h2M14 13h2M8 17h2" /></svg>
  }
}

export default function FeaturesSection() {
  return (
    <section className="features-section" id="funkcje">
      <div className="features-inner">
        <div className="features-intro">
          <span className="eyebrow">MNIEJ ROZPROSZENIA, WIĘCEJ WSPÓŁPRACY</span>
          <h2>Wszystko, czego potrzebuje<br />dobrze zgrany zespół.</h2>
          <p>Od pierwszego zadania po wspólny sukces — praca zespołu wreszcie ma swoje miejsce.</p>
        </div>
        <div className="feature-grid">
          {features.map((feature) => (
            <article className="feature-card" key={feature.number}>
              <div className="feature-card-top"><span className={`feature-icon ${feature.tone}`}><FeatureIcon name={feature.icon} /></span><span className="feature-number">{feature.number}</span></div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
              <span className="feature-arrow" aria-hidden="true">↗</span>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
