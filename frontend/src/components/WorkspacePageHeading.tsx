import type { ReactNode } from 'react'

type Props = {
  label: string
  title: string
  description?: string
  children?: ReactNode
}

export default function WorkspacePageHeading({ label, title, description, children }: Props) {
  const lowerLabel = label.trim().toLocaleLowerCase()
  const caption = lowerLabel.charAt(0).toLocaleUpperCase() + lowerLabel.slice(1)

  return (
    <header className="workspace-page-heading">
      <div className="workspace-page-heading-copy">
        {caption && <span className="workspace-page-label">{caption}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </header>
  )
}
