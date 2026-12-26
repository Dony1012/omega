import { ArrowRight, Eye, Fingerprint, HeartHandshake, Lightbulb, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageHero } from '../components/PageHero'
import { SectionHeading } from '../components/SectionHeading'

const values = [
  { icon: Eye, name: 'Transparency', text: 'Make important product information, terms, risks, and limitations clear.' },
  { icon: ShieldCheck, name: 'Responsibility', text: 'Prioritize appropriate safeguards and honest disclosure over hype.' },
  { icon: Lightbulb, name: 'Thoughtful technology', text: 'Use technology to make financial information more understandable.' },
  { icon: HeartHandshake, name: 'Respect for people', text: 'Build useful experiences with care for users and their information.' },
]

export function AboutPage() {
  return (
    <>
      <PageHero eyebrow="ABOUT OMEGA EMPIRE" title={<>A modern platform,<br /><em>built thoughtfully.</em></>} description="Omega Empire is developing a technology-driven experience for exploring financial information and digital-asset categories, with clarity and responsible disclosure at its center." />
      <section className="section-wrap section-block about-intro">
        <div className="about-statement"><span className="statement-mark">Ω</span><p>We believe access to financial technology should be accompanied by clear information, careful design, and a candid explanation of what is — and is not — available.</p></div>
        <div className="about-copy"><div className="eyebrow"><span className="eyebrow-rule" />OUR PURPOSE</div><h2>Make complexity<br />easier to navigate.</h2><p>Omega Empire is in development. Our aim is to bring research, account tools, and future portfolio information into one coherent digital experience. We do not claim a track record, licensing status, product availability, or investment performance.</p><p>Before any financial service is offered, the relevant business model, regulatory requirements, product terms, and service providers must be established and reviewed.</p><Link className="text-arrow" to="/risk-disclosure">Read the risk disclosure <ArrowRight size={15} /></Link></div>
      </section>
      <section className="mission-vision-band section-band">
        <div className="section-wrap mission-vision-grid">
          <article><span className="eyebrow"><span className="eyebrow-rule" />OUR MISSION</span><h2>Empower informed<br />financial decisions.</h2><p>Build an understandable technology experience that supports access to clear information and responsible exploration.</p></article>
          <article><span className="eyebrow"><span className="eyebrow-rule" />OUR VISION</span><h2>Make transparency<br />part of the platform.</h2><p>Develop digital financial tools where users can see what is available, how it works, and what risks remain.</p></article>
        </div>
      </section>
      <section className="about-values-band section-band">
        <div className="section-wrap">
          <SectionHeading eyebrow="WHAT GUIDES US" title="Values before features." description="The principles we use to guide the platform as it develops." />
          <div className="value-grid">{values.map(({ icon: Icon, name, text }, index) => <article className="value-card" key={name}><span className="value-index">0{index + 1}</span><Icon size={22} /><h3>{name}</h3><p>{text}</p></article>)}</div>
        </div>
      </section>
      <section className="section-wrap section-block approach-section">
        <div className="approach-lead"><div className="eyebrow"><span className="eyebrow-rule" />OUR APPROACH</div><h2>Technology,<br />with accountability.</h2><p>Technology can make financial experiences more accessible, but it does not remove market, operational, regulatory, or counterparty risk. We intend to present capabilities accurately and avoid claims that have not been independently substantiated.</p></div>
        <div className="approach-points">
          <article><Fingerprint size={19} /><div><h3>Account tools</h3><p>Future account features should be designed with privacy and access control in mind.</p></div></article>
          <article><Eye size={19} /><div><h3>Clear information</h3><p>Actual products and services must have published terms, fees, and risk disclosures.</p></div></article>
          <article><ShieldCheck size={19} /><div><h3>Responsible practices</h3><p>Relevant compliance controls and provider approvals are prerequisites, not marketing claims.</p></div></article>
        </div>
      </section>
      <section className="simple-cta"><span className="simple-cta-icon"><HeartHandshake size={20} /></span><div><h2>Learn how the platform is intended to work.</h2><p>Review the future user journey and what needs to be in place first.</p></div><Link className="button button-outline" to="/how-it-works">How it works <ArrowRight size={15} /></Link></section>
    </>
  )
}
