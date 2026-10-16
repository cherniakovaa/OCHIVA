type FeatureIconName = 'projects' | 'tasks' | 'communication' | 'calendar'

const features: { number: string; title: string; description: string; icon: FeatureIconName; tone: string }[] = [
  {
    number: '01',
    title: 'Project management',
    description: 'Keep projects organized, priorities clear, and progress in view.',
    icon: 'projects',
    tone: 'feature-mint',
  },
  {
    number: '02',
    title: 'Tasks and bugs',
    description: 'Plan tasks, track bugs, and keep fixes moving.',
    icon: 'tasks',
    tone: 'feature-lilac',
  },
  {
    number: '03',
    title: 'Team chat',
    description: 'Keep conversations and decisions close to the work.',
    icon: 'communication',
    tone: 'feature-peach',
  },
  {
    number: '04',
    title: 'Calendar and meetings',
    description: 'Plan meetings and keep team dates in one place.',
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
      return <svg {...commonProps}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" /><path d="M8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01" /></svg>
    case 'calendar':
      return <svg {...commonProps}><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 13h2M14 13h2M8 17h2" /></svg>
  }
}

export default function FeaturesSection() {
  return (
    <section className="features-section" id="funkcje">
      <div className="features-inner">
        <div className="features-intro">
          <span className="eyebrow">LESS SCATTER. MORE TEAMWORK.</span>
          <h2>Everything your team needs<br />to do great work.</h2>
          <p>From the first task to the final win, your team’s work finally has a home.</p>
        </div>
        <div className="feature-grid">
          {features.map((feature) => (
            <article className="feature-card" key={feature.number}>
              <div className="feature-card-top"><span className={`feature-icon ${feature.tone}`}><FeatureIcon name={feature.icon} /></span><span className="feature-number">{feature.number}</span></div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
