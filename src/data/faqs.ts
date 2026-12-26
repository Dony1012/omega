export type FaqCategory = 'Platform' | 'Account' | 'Investment' | 'Payments' | 'Withdrawals' | 'Security'

export interface FaqItem {
  category: FaqCategory
  question: string
  answer: string
}

export const faqItems: FaqItem[] = [
  { category: 'Platform', question: 'What is Omega Empire?', answer: 'Omega Empire is developing a technology-driven platform for investment information and digital-asset portfolio tools. This public website is informational; account and financial services are not currently available.' },
  { category: 'Platform', question: 'How does Omega Empire work?', answer: 'The intended journey is to learn about the platform, review any published product disclosures, and complete required eligibility steps if services are launched. No investment products are currently available.' },
  { category: 'Account', question: 'How do I create an account?', answer: 'Registration is not open yet. Login and account registration will be introduced in a later development stage after the required services and safeguards are ready.' },
  { category: 'Investment', question: 'What investment opportunities are available?', answer: 'None are currently available. Categories on this website are informational only; they are not offers, recommendations, or products.' },
  { category: 'Investment', question: 'How are investment risks disclosed?', answer: 'Any future product would need its own terms, fees, risk information, eligibility criteria, and performance methodology. Those details have not been established for an active product.' },
  { category: 'Payments', question: 'Which payment methods are supported?', answer: 'No deposit or payout methods are currently enabled. Do not send funds or digital assets to anyone claiming to represent this preview.' },
  { category: 'Payments', question: 'How do deposits work?', answer: 'Deposits are not available. No payment provider is connected to this public website.' },
  { category: 'Withdrawals', question: 'How do withdrawals work?', answer: 'Withdrawals are not available. Any future withdrawal terms and processing conditions will be disclosed before a service is launched.' },
  { category: 'Withdrawals', question: 'What is the investment maturity period?', answer: 'No investment product or maturity period is currently offered. Future product-specific maturity and withdrawal terms must be published before availability.' },
  { category: 'Security', question: 'How is my personal information handled?', answer: 'The public website does not currently have an account system or connected contact/newsletter backend. Do not submit sensitive personal, financial, or identity information through preview forms.' },
  { category: 'Platform', question: 'Is AI or automated trading active?', answer: 'No. The website does not connect to a trading engine. Any financial chart artwork is illustrative.' },
  { category: 'Account', question: 'How can I contact customer support?', answer: 'A verified support email and contact system have not yet been configured. Check this page for updates before sharing personal information.' },
]
