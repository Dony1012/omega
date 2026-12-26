import { ArrowRight, ArrowUpRight, BadgeCheck, CircleHelp, Eye, Fingerprint, Gem, Handshake, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Calculator } from '../components/Calculator'
import { FaqAccordion } from '../components/FaqAccordion'
import { HeroArtwork } from '../components/HeroArtwork'
import { OpportunityCard } from '../components/OpportunityCard'
import { SectionHeading } from '../components/SectionHeading'
import { faqItems } from '../data/faqs'
import { opportunityCategories, platformFacts, potentialAssets } from '../data/siteConfig'

const highlights = [
  { icon: LockKeyhole, title: 'Secure Account Management', text: 'Account safeguards are a development priority. No security certification or live account service is claimed.' },
  { icon: Sparkles, title: 'Technology-Driven Platform', text: 'A modern information experience; no AI or automated trading engine is currently active.' },
  { icon: Gem, title: 'Digital Asset Opportunities', text: 'Educational information on digital-asset categories. No assets or offers are currently supported.' },
  { icon: Eye, title: 'Transparent Transactions', text: 'Clear terms and verified records are foundational requirements for any future service.' },
]

const steps = [
  { n: '01', title: 'Create an account', text: 'Account registration will be introduced in a later development stage.' },
  { n: '02', title: 'Complete verification', text: 'Identity and eligibility checks must be implemented before regulated services.' },
  { n: '03', title: 'Review opportunities', text: 'Read actual product terms and risk disclosures before making any decision.' },
  { n: '04', title: 'Monitor activity', text: 'Follow portfolio and transaction information based on verified records.' },
]

const principles = [
  { icon: Fingerprint, title: 'Account management', text: 'Clear tools for managing account information and security when accounts launch.' },
  { icon: ShieldCheck, title: 'Responsible information', text: 'Risk, fee, and eligibility details should be easy to find and understand.' },
  { icon: Handshake, title: 'Customer assistance', text: 'Support channels will be published when a verified support process is ready.' },
]

export function HomePage() {
  return (
    <>
      <section className="hero-section">
        <div className="hero-content">
          <div className="eyebrow"><span className="eyebrow-rule" />A NEW PERSPECTIVE ON FINANCE</div>
          <h1><span>OMEGA</span><strong>EMPIRE</strong></h1>
          <p className="hero-tagline">Invest. <span>Trade.</span> Earn.</p>
          <p className="hero-description">Discover a technology-driven financial platform designed to help users explore investment opportunities, manage digital assets, and monitor portfolio performance.</p>
          <div className="hero-actions">
            <Link className="button button-gold" to="/how-it-works">Get started <ArrowRight size={16} /></Link>
            <Link className="button button-outline" to="/investment-opportunities">Explore opportunities <ArrowUpRight size={15} /></Link>
          </div>
          <p className="hero-note"><BadgeCheck size={15} /> Public information only — no financial services are enabled.</p>
        </div>
        <HeroArtwork />
        <div className="hero-footnote"><span>01</span> PLATFORM INTRODUCTION <i /> OMEGA EMPIRE</div>
      </section>

      <section className="section-wrap section-block">
        <SectionHeading eyebrow="THE OMEGA APPROACH" title={<>Designed for a more<br />considered financial journey.</>} description="A clear and thoughtful digital experience for exploring financial information — with responsible disclosure at its core." />
        <div className="highlight-grid">
          {highlights.map(({ icon: Icon, title, text }, index) => (
            <article className="highlight-card" key={title}>
              <div className="highlight-card-top"><span className="feature-icon"><Icon size={20} /></span><span className="feature-number">0{index + 1}</span></div>
              <h3>{title}</h3><p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="platform-facts section-wrap" aria-label="Platform information">
        <div className="facts-heading"><span className="eyebrow">TRANSPARENCY FIRST</span><p>We publish verified figures only.</p></div>
        <div className="facts-grid">
          {platformFacts.map(({ icon: Icon, label, value, note }) => (
            <article className="fact-card" key={label}>
              <span className="fact-icon"><Icon size={18} /></span>
              <span className="fact-label">{label}</span>
              <strong>{value}</strong>
              <small>{note}</small>
            </article>
          ))}
        </div>
      </section>

      <section className="section-band opportunities-band">
        <div className="section-wrap">
          <div className="section-row">
            <SectionHeading eyebrow="EXPLORE THE LANDSCAPE" title={<>Opportunities,<br />with perspective.</>} description="These are informational categories only. No investment products are currently published or available." />
            <Link className="section-more" to="/investment-opportunities">Explore all categories <ArrowRight size={15} /></Link>
          </div>
          <div className="opportunity-grid">
            {opportunityCategories.map((opportunity) => <OpportunityCard key={opportunity.slug} opportunity={opportunity} />)}
          </div>
          <p className="section-disclaimer"><ShieldCheck size={15} />All product terms, limits, duration, and authorizations remain unconfigured. Nothing on this website is an offer to invest.</p>
        </div>
      </section>

      <section className="section-wrap section-block home-calculator">
        <SectionHeading eyebrow="SCENARIO EXPLORER" title={<>Model a possibility.<br /><em>Not a promise.</em></>} description="Use a rate you choose to see a mathematical illustration. The result is not an Omega Empire estimate, projection, or promise." />
        <Calculator />
        <div className="center-link"><Link className="text-arrow" to="/calculator">Open the full calculator <ArrowRight size={15} /></Link></div>
      </section>

      <section className="how-band section-band">
        <div className="section-wrap how-layout">
          <div className="how-intro">
            <SectionHeading eyebrow="A THOUGHTFUL PROCESS" title={<>Start with<br />understanding.</>} description="If the platform launches, each step should be clear, verified, and designed around informed participation." />
            <Link className="text-arrow" to="/how-it-works">How it works <ArrowRight size={15} /></Link>
          </div>
          <div className="home-timeline">
            {steps.map((step) => <article className="home-step" key={step.n}><span className="step-marker">{step.n}</span><div><h3>{step.title}</h3><p>{step.text}</p></div><ArrowRight size={15} /></article>)}
          </div>
        </div>
      </section>

      <section className="section-wrap section-block why-section">
        <SectionHeading eyebrow="WHY OMEGA EMPIRE" title="Built around clarity." description="Our public-facing approach is grounded in thoughtful product design, transparency, and responsible financial information." centered />
        <div className="principle-grid">
          {principles.map(({ icon: Icon, title, text }) => <article className="principle-card" key={title}><span className="principle-icon"><Icon size={20} /></span><h3>{title}</h3><p>{text}</p></article>)}
        </div>
      </section>

      <section className="assets-band section-band">
        <div className="section-wrap assets-layout">
          <div><div className="eyebrow"><span className="eyebrow-rule" />DIGITAL ASSET INFORMATION</div><h2>Considered carefully.<br /><em>Enabled only when ready.</em></h2><p>These names are examples of assets that may be considered for future support. They are not currently supported for deposits, trading, custody, or withdrawals.</p><Link className="text-arrow" to="/risk-disclosure">Understand digital-asset risks <ArrowRight size={15} /></Link></div>
          <div className="asset-list" aria-label="Potential assets under consideration">
            {potentialAssets.map((asset, index) => <div className="asset-row" key={asset.symbol}><span className={`asset-symbol asset-${index}`}>{asset.symbol.slice(0, 1)}</span><span><b>{asset.name}</b><small>{asset.symbol} · potential future consideration</small></span><span className="asset-pending">NOT ENABLED</span></div>)}
            <div className="asset-disclosure"><CircleHelp size={15} />No digital assets or blockchain networks are currently integrated.</div>
          </div>
        </div>
      </section>

      <section className="section-wrap section-block referral-preview">
        <div className="referral-visual"><div className="referral-orbit" /><span className="referral-glyph">Ω</span><div className="referral-chip"><Handshake size={16} /> COMMUNITY</div></div>
        <div className="referral-copy"><div className="eyebrow"><span className="eyebrow-rule" />GROW TOGETHER, RESPONSIBLY</div><h2>A referral program<br /><em>with clear terms.</em></h2><p>We intend to provide a transparent way to share the platform once it is ready. Referral rewards, eligibility, and terms have not been published; there is no active referral offer.</p><Link className="button button-outline" to="/referral-program">Learn about referrals <ArrowRight size={15} /></Link></div>
      </section>

      <section className="section-wrap section-block home-faq">
        <div className="section-row"><SectionHeading eyebrow="GOOD TO KNOW" title="Questions, answered." description="Find clear answers about what is and is not available today." /><Link className="section-more" to="/faq">Visit help center <ArrowRight size={15} /></Link></div>
        <FaqAccordion items={faqItems.slice(0, 5)} />
      </section>

      <section className="home-cta">
        <div className="cta-symbol">Ω</div><div><span className="eyebrow">OMEGA EMPIRE</span><h2>Clarity comes first.</h2><p>Explore the platform information and learn about our approach.</p></div><Link className="button button-gold" to="/about">Discover our approach <ArrowRight size={15} /></Link>
      </section>
    </>
  )
}
