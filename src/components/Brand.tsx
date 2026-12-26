import { Crown } from 'lucide-react'
import { Link } from 'react-router-dom'

export function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <Link className={`brand${footer ? ' brand-footer' : ''}`} to="/" aria-label="Omega Empire home">
      <span className="brand-emblem" aria-hidden="true">
        <Crown size={15} strokeWidth={1.8} />
        <span>Ω</span>
      </span>
      <span className="brand-name">
        <strong>OMEGA</strong>
        <strong>EMPIRE</strong>
        {!footer && <small>INVEST. TRADE. EARN.</small>}
      </span>
    </Link>
  )
}
