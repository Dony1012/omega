import { ArrowRight, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Opportunity } from '../data/siteConfig'

export function OpportunityCard({ opportunity }: { opportunity: Opportunity }) {
  const Icon = opportunity.icon

  return (
    <article className="opportunity-card">
      <div className="opportunity-card-top">
        <span className="opportunity-icon"><Icon size={20} strokeWidth={1.7} /></span>
        <span className="not-available">NOT AVAILABLE</span>
      </div>
      <span className="opportunity-category">{opportunity.category}</span>
      <h3>{opportunity.name}</h3>
      <p>{opportunity.description}</p>
      <div className="opportunity-facts">
        <span><ShieldAlert size={14} />{opportunity.risk}</span>
        <span>Required amount <b>${opportunity.requiredAmount}</b></span>
        <span>Duration <b>{opportunity.duration ?? 'Owner approval required'}</b></span>
        <span>Benefits <b>{opportunity.benefits}</b></span>
        <span>Fees <b>{opportunity.fees}</b></span>
      </div>
      <Link className="opportunity-link" to={`/investment-opportunities/${opportunity.slug}`}>
        View category details <ArrowRight size={15} />
      </Link>
    </article>
  )
}
