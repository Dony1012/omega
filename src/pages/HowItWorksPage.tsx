import { ArrowDownToLine, ArrowRight, BadgeCheck, BookOpenCheck, CircleHelp, Fingerprint, LineChart, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageHero } from '../components/PageHero'
import { SectionHeading } from '../components/SectionHeading'

const process = [
  { icon: Fingerprint, title: 'Create an account', description: 'Account registration is planned for a later stage. Registration and sign-in are not currently available.' },
  { icon: BadgeCheck, title: 'Complete identity checks', description: 'If services launch, identity and eligibility verification will be required as appropriate to the business and jurisdiction.' },
  { icon: BookOpenCheck, title: 'Understand the options', description: 'Review complete product terms, fees, eligibility, liquidity, and risk disclosures before deciding whether to participate.' },
  { icon: LineChart, title: 'Monitor verified activity', description: 'Future portfolio and transaction screens should be based on confirmed records, not estimates or fabricated activity.' },
]

export function HowItWorksPage() {
  return (
    <>
      <PageHero eyebrow="HOW IT WORKS" title={<>Understand every step<br /><em>before you begin.</em></>} description="A clear outline of the journey Omega Empire intends to support. No account, payment, investment, or trading service is currently enabled." />
      <section className="section-wrap section-block process-section">
        <SectionHeading eyebrow="THE PLATFORM JOURNEY" title="Four steps, with clarity." description="Each stage depends on appropriate product design, verification, provider readiness, and applicable approvals." />
        <div className="process-list">
          {process.map(({ icon: Icon, title, description }, index) => <article className="process-step" key={title}><span className="process-step-number">0{index + 1}</span><span className="process-step-icon"><Icon size={22} /></span><div><h3>{title}</h3><p>{description}</p></div><ArrowRight size={17} /></article>)}
        </div>
      </section>
      <section className="funding-band section-band">
        <div className="section-wrap funding-layout">
          <div><div className="eyebrow"><span className="eyebrow-rule" />PAYMENTS & FUNDING</div><h2>Funding only after<br /><em>services are approved.</em></h2><p>No payment methods are currently available. Funding would only be considered after a provider has explicitly approved the use case and the relevant legal, operational, and security requirements are met.</p></div>
          <div className="funding-notice"><span><ArrowDownToLine size={21} /></span><div><b>No deposits or payouts enabled</b><p>Do not send money, cryptocurrency, or identity documents in response to this website.</p></div></div>
        </div>
      </section>
      <section className="section-wrap section-block maturity-section">
        <div className="maturity-icon"><ShieldAlert size={25} /></div><div><div className="eyebrow"><span className="eyebrow-rule" />MATURITY & WITHDRAWALS</div><h2>Terms depend on the actual product.</h2><p>There is no current investment maturity schedule or withdrawal service. Any future maturity date, lock period, fees, and withdrawal rules would need to be described in the specific product terms before an investment is available.</p><Link className="text-arrow" to="/faq">Read frequently asked questions <CircleHelp size={15} /></Link></div>
      </section>
    </>
  )
}
