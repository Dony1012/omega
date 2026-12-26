import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { FaqAccordion } from '../components/FaqAccordion'
import { PageHero } from '../components/PageHero'
import { faqItems, type FaqCategory } from '../data/faqs'

const categories: ('All questions' | FaqCategory)[] = ['All questions', 'Platform', 'Account', 'Investment', 'Payments', 'Withdrawals', 'Security']

export function FaqPage() {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<(typeof categories)[number]>('All questions')
  const filtered = useMemo(() => faqItems.filter((item) => {
    const matchesCategory = selected === 'All questions' || item.category === selected
    const term = query.trim().toLocaleLowerCase()
    return matchesCategory && (!term || `${item.question} ${item.answer} ${item.category}`.toLocaleLowerCase().includes(term))
  }), [query, selected])

  return (
    <>
      <PageHero eyebrow="HELP & FAQ" title={<>Clear answers.<br /><em>No guesswork.</em></>} description="Questions about Omega Empire and what is currently available. This website does not provide active investment, account, or payment services." />
      <section className="section-wrap section-block faq-page">
        <label className="faq-search"><Search size={17} /><span className="sr-only">Search frequently asked questions</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a question or topic" /></label>
        <div className="faq-categories" role="group" aria-label="Filter FAQs by category">
          {categories.map((category) => <button key={category} type="button" className={selected === category ? 'faq-category active' : 'faq-category'} aria-pressed={selected === category} onClick={() => setSelected(category)}>{category}</button>)}
        </div>
        {filtered.length ? <FaqAccordion items={filtered} /> : <div className="no-results"><Search size={20} /><b>No matching questions</b><p>Try a different search or category.</p></div>}
      </section>
    </>
  )
}
