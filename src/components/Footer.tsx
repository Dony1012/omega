import { ArrowUpRight, Mail, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { contactConfig } from '../data/siteConfig'
import { Brand } from './Brand'
import { NewsletterForm } from './NewsletterForm'

const COPYRIGHT_YEAR = 2026

const companyLinks = [
  { label: 'About Omega Empire', to: '/about' },
  { label: 'How it works', to: '/how-it-works' },
  { label: 'Referral program', to: '/referral-program' },
  { label: 'Frequently asked questions', to: '/faq' },
]

const platformLinks = [
  { label: 'Investment opportunities', to: '/investment-opportunities' },
  { label: 'Scenario calculator', to: '/calculator' },
  { label: 'Contact & support', to: '/contact' },
]

const legalLinks = [
  { label: 'Terms and conditions', to: '/terms' },
  { label: 'Privacy policy', to: '/privacy' },
  { label: 'Risk disclosure', to: '/risk-disclosure' },
]

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-topline" />
      <div className="footer-grid">
        <div className="footer-brand-column">
          <Brand footer />
          <p>Invest. Trade. Earn.<br /><span>A technology-driven financial platform under development.</span></p>
          <div className="footer-disclaimer"><ShieldCheck size={15} />No investment products or payment services are currently available.</div>
        </div>
        <FooterLinkGroup title="Company" links={companyLinks} />
        <FooterLinkGroup title="Platform" links={platformLinks} />
        <FooterLinkGroup title="Legal" links={legalLinks} />
        <div className="footer-newsletter">
          <span className="footer-group-title">Stay informed</span>
          <p>Updates will be available when a verified newsletter service is connected.</p>
          <NewsletterForm />
          <div className="footer-contact"><Mail size={14} />{contactConfig.email ?? 'Contact email to be announced'}</div>
          {contactConfig.socials.length > 0
            ? <div className="footer-socials">{contactConfig.socials.map((social) => <a key={social.href} href={social.href} target="_blank" rel="noreferrer">{social.label}<ArrowUpRight size={12} /></a>)}</div>
            : <p className="footer-social-note">Official social accounts will be listed when confirmed.</p>}
        </div>
      </div>
      <div className="footer-bottom">
        <span>© {COPYRIGHT_YEAR} Omega Empire. All rights reserved.</span>
        <span className="footer-bottom-note">Public information only · Not an offer to invest or financial advice</span>
        <Link to="/risk-disclosure">Read risk disclosure <ArrowUpRight size={13} /></Link>
      </div>
    </footer>
  )
}

function FooterLinkGroup({ title, links }: { title: string; links: { label: string; to: string }[] }) {
  return (
    <div className="footer-link-group">
      <span className="footer-group-title">{title}</span>
      {links.map(({ label, to }) => <Link key={to} to={to}>{label}</Link>)}
    </div>
  )
}
