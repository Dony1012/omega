import { AlertTriangle, FileText, ShieldCheck } from 'lucide-react'
import { PageHero } from '../components/PageHero'
import { legalConfig } from '../data/siteConfig'

type LegalDocument = 'terms' | 'privacy' | 'risk'

const documents: Record<LegalDocument, { eyebrow: string; title: string; intro: string; sections: { title: string; text: string }[] }> = {
  terms: {
    eyebrow: 'TERMS & CONDITIONS',
    title: 'Terms and conditions.',
    intro: 'This page provides a draft structure only. It is not a finalized contract and does not create access to any financial service.',
    sections: [
      { title: '1. Website information', text: 'The public website is provided for general informational purposes. Content may change and should not be treated as a solicitation, recommendation, or offer to buy or sell a financial product.' },
      { title: '2. No financial services currently available', text: 'Accounts, investments, trading, deposits, custody, and withdrawals are not enabled through this website. Do not send funds or digital assets.' },
      { title: '3. Future product terms', text: 'Any future product would require separate, complete terms describing eligibility, risks, fees, liquidity, duration, and other material information before it is made available.' },
      { title: '4. Use of website', text: 'Users should not misuse, disrupt, or attempt to gain unauthorized access to the website. Applicable governing law, dispute processes, and user rights have not been finalized.' },
      { title: '5. Contact and updates', text: 'Verified contact details and procedures will be published after they are configured. This draft must be reviewed by qualified legal and compliance advisers.' },
    ],
  },
  privacy: {
    eyebrow: 'PRIVACY POLICY',
    title: 'Privacy policy.',
    intro: 'This page is a draft outline. The company’s actual data controller details, retention periods, legal bases, and user rights process must be confirmed before launch.',
    sections: [
      { title: '1. Data controller and contact', text: 'The responsible legal entity and verified privacy contact have not yet been configured. This information must be published before personal-data services are offered.' },
      { title: '2. Information collected', text: 'The public contact and newsletter forms are frontend previews and do not send or store submissions. Hosting infrastructure may process technical request data according to its configuration; that processing must be documented for the deployed service.' },
      { title: '3. Purpose and legal basis', text: 'Purposes, legal bases, retention periods, and any processors or international transfers must be assessed and described in a finalized policy. No account or payment data collection is implemented in this site.' },
      { title: '4. Security and retention', text: 'Specific security controls and retention schedules are not represented by this draft. Sensitive personal, identity, financial, or authentication details should not be submitted through the preview.' },
      { title: '5. Your rights', text: 'Applicable data rights, complaint channels, and response procedures depend on the final operating entity and jurisdictions served and must be confirmed by privacy counsel.' },
    ],
  },
  risk: {
    eyebrow: 'RISK DISCLOSURE',
    title: 'Understand the risks.',
    intro: 'This general draft is not a complete disclosure for any specific product. No investment products are currently available through this website.',
    sections: [
      { title: 'Loss of principal', text: 'Investment values can fall, and an investor may lose some or all of the amount invested. There are no guaranteed returns on this website.' },
      { title: 'Market and volatility risk', text: 'Market prices, liquidity, interest rates, foreign exchange, and broader economic conditions can change quickly and unpredictably. Digital assets may experience extreme volatility.' },
      { title: 'Liquidity and maturity risk', text: 'An investment may be difficult or impossible to sell or withdraw when desired. Any lock period, maturity date, and withdrawal terms would be product-specific and must be disclosed before participation.' },
      { title: 'Technology and counterparty risk', text: 'Technology failures, cyber incidents, operational errors, service-provider failures, and custody arrangements can result in delays, loss, or restricted access.' },
      { title: 'No advice or performance claim', text: 'Website information and calculator scenarios are educational only, not personalized investment, tax, or legal advice, and not a prediction of future results. Seek independent professional advice where appropriate.' },
    ],
  },
}

export function LegalPage({ document }: { document: LegalDocument }) {
  const content = documents[document]
  return (
    <>
      <PageHero eyebrow={content.eyebrow} title={<>{content.title}<br /><em>Draft for review.</em></>} description={content.intro} />
      <section className="section-wrap section-block legal-page">
        <div className="legal-review-alert"><AlertTriangle size={18} /><div><b>Not final legal content</b><p>{legalConfig.reviewNote}</p></div></div>
        <div className="legal-layout">
          <aside className="legal-contents"><span>ON THIS PAGE</span>{content.sections.map((section, index) => <a key={section.title} href={`#legal-${index + 1}`}>{section.title}</a>)}</aside>
          <div className="legal-sections">{content.sections.map((section, index) => <section id={`legal-${index + 1}`} key={section.title}><span className="legal-section-icon">{document === 'privacy' ? <ShieldCheck size={17} /> : <FileText size={17} />}</span><h2>{section.title}</h2><p>{section.text}</p></section>)}</div>
        </div>
      </section>
    </>
  )
}
