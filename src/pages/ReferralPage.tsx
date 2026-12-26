import { ArrowRight, BadgeCheck, CircleHelp, Gift, ShieldAlert, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { FaqAccordion } from '../components/FaqAccordion'
import { PageHero } from '../components/PageHero'
import { SectionHeading } from '../components/SectionHeading'
import { faqItems } from '../data/faqs'
import { referralConfig } from '../data/siteConfig'

const referralFaqs = [
  { category: 'Platform' as const, question: 'Is the referral program active?', answer: 'No. The referral program is not active and there is no referral link or reward available.' },
  { category: 'Platform' as const, question: 'How will referral eligibility work?', answer: 'Eligibility and any reward conditions have not been established. Complete terms would be published before activation.' },
  { category: 'Platform' as const, question: 'Will rewards depend on new users making investments?', answer: 'No recruitment-based investment-return structure is intended. Any future program must use lawful, clearly disclosed eligibility rules.' },
  { category: 'Platform' as const, question: 'Can I invite friends now?', answer: 'There is no active referral offer. Please do not represent that a referral reward is available.' },
]

export function ReferralPage() {
  return (
    <>
      <PageHero eyebrow="REFERRAL PROGRAM" title={<>Share responsibly.<br /><em>Terms come first.</em></>} description="Omega Empire intends to explore a transparent referral experience. There is no active program, referral link, or reward at this time." />
      <section className="section-wrap section-block referral-detail">
        <div className="referral-status-card"><span className="referral-status-icon"><Gift size={22} /></span><span className="eyebrow">CURRENT PROGRAM STATUS</span><h2>Not active</h2><p>{referralConfig.rewardDescription}</p><div className="status-pill status-pill-muted"><i />Enrollment unavailable</div></div>
        <div className="referral-detail-copy"><SectionHeading eyebrow="A FUTURE PROGRAM" title={<>A referral program<br />built on clear rules.</>} description="If launched, the program will explain how referrals are attributed, who qualifies, when any benefit is earned, and what exclusions apply." /><ul className="check-list"><li><BadgeCheck size={17} />Published eligibility criteria</li><li><BadgeCheck size={17} />Clear reward and timing disclosures</li><li><BadgeCheck size={17} />No guaranteed investment returns</li><li><BadgeCheck size={17} />No rewards funded by new-user investment deposits</li></ul><Link className="text-arrow" to="/terms">Review draft terms information <ArrowRight size={15} /></Link></div>
      </section>
      <section className="referral-steps-band section-band">
        <div className="section-wrap"><SectionHeading eyebrow="HOW IT MAY WORK" title="Three clear steps." description="This outline describes an intended future journey, not a currently available program." /><div className="referral-steps"><article><span>01</span><UsersRound size={20} /><h3>Invite thoughtfully</h3><p>Share only approved, accurate information about the platform.</p></article><article><span>02</span><BadgeCheck size={20} /><h3>Eligibility is checked</h3><p>Any future criteria will be disclosed and applied consistently.</p></article><article><span>03</span><Gift size={20} /><h3>Terms define benefits</h3><p>No reward or payment is due unless published rules explicitly say so.</p></article></div></div>
      </section>
      <section className="section-wrap section-block referral-detail">
        <div className="detail-layout">
          <article className="dashboard-card"><span className="eyebrow">ROLEX REWARD</span><h2>Rolex wristwatch</h2><p>Published qualification target: 20 eligible and verified referrals.</p><div className="status-pill status-pill-muted"><i />Not active</div></article>
          <article className="dashboard-card"><span className="eyebrow">CAR REWARD</span><h2>Vehicle reward</h2><p>Vehicle category and qualification threshold have not been established or approved.</p><div className="status-pill status-pill-muted"><i />Owner approval required</div></article>
          <article className="dashboard-card"><span className="eyebrow">DUBAI TRIP</span><h2>Dubai travel reward</h2><p>The company-sponsored trip and covered expenses are not established. Eligibility, travel dates, exclusions, and claim terms require approval.</p><div className="status-pill status-pill-muted"><i />Owner approval required</div></article>
        </div>
      </section>
      <section className="section-wrap section-block referral-faq"><div className="section-row"><SectionHeading eyebrow="REFERRAL QUESTIONS" title="Good to know." description="The referral offer remains unavailable while its terms are being established." /><span className="inline-note"><CircleHelp size={15} />No current reward</span></div><FaqAccordion items={referralFaqs} /></section>
      <section className="risk-callout referral-risk"><ShieldAlert size={18} /><p>{faqItems.find((item) => item.question === 'What investment opportunities are available?')?.answer} Referral participation must not be presented as an investment return.</p></section>
    </>
  )
}
