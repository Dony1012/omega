import { ArrowUpRight, BriefcaseBusiness, Clock3, Mail, MessageSquareText, ShieldAlert } from 'lucide-react'
import { ContactForm } from '../components/ContactForm'
import { PageHero } from '../components/PageHero'
import { contactConfig } from '../data/siteConfig'

export function ContactPage() {
  return (
    <>
      <PageHero eyebrow="CONTACT & SUPPORT" title={<>We value clear<br /><em>communication.</em></>} description="A support channel will be listed here once it is configured and monitored. The contact form below is a frontend-only preview and does not send or store your message." />
      <section className="section-wrap section-block contact-layout">
        <div className="contact-side">
          <div className="eyebrow"><span className="eyebrow-rule" />HOW TO REACH US</div><h2>Support details<br />coming soon.</h2><p>We will publish verified contact information before accepting account or financial inquiries.</p>
          <div className="contact-info-list">
            <article><span><Mail size={17} /></span><div><b>Email support</b><p>{contactConfig.email ?? 'Not yet configured'}</p></div></article>
            <article><span><Clock3 size={17} /></span><div><b>Support hours</b><p>Not yet published</p></div></article>
            <article><span><BriefcaseBusiness size={17} /></span><div><b>Business inquiries</b><p>Contact channel to be announced</p></div></article>
          </div>
          <div className="social-links">{contactConfig.socials.length > 0 ? contactConfig.socials.map((social) => <a key={social.href} href={social.href} target="_blank" rel="noreferrer">{social.label}<ArrowUpRight size={13} /></a>) : <span>Official social media links are not configured yet.</span>}</div>
          <div className="contact-caution"><ShieldAlert size={16} /><span>Do not send account passwords, private keys, seed phrases, identity documents, or payment details through this preview.</span></div>
        </div>
        <div className="contact-form-card"><div className="contact-form-heading"><span><MessageSquareText size={19} /></span><div><b>Send an inquiry</b><small>Preview form · no message is sent</small></div></div><ContactForm /></div>
      </section>
    </>
  )
}
