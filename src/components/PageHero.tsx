import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export function PageHero({ eyebrow, title, description, children }: { eyebrow: string; title: ReactNode; description: string; children?: ReactNode }) {
  return (
    <section className="page-hero">
      <div className="page-hero-orb page-hero-orb-one" />
      <div className="page-hero-orb page-hero-orb-two" />
      <div className="page-hero-inner">
        <div className="eyebrow"><span className="eyebrow-rule" />{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
        {children && <div className="page-hero-actions">{children}</div>}
        <div className="breadcrumbs"><Link to="/">Home</Link><span>/</span><span>{eyebrow}</span></div>
      </div>
    </section>
  )
}
