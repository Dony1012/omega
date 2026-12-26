import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <section className="not-found">
      <span className="eyebrow"><span className="eyebrow-rule" />404 · PAGE NOT FOUND</span>
      <h1>This page is not<br /><em>on the map.</em></h1>
      <p>The address may be outdated, or the page may not have been published.</p>
      <div className="not-found-actions"><Link className="button button-gold" to="/">Return home <ArrowRight size={15} /></Link><Link className="text-arrow" to="/contact"><ArrowLeft size={15} />Contact information</Link></div>
    </section>
  )
}
