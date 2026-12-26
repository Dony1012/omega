import type { FaqItem } from '../data/faqs'

export function FaqAccordion({ items }: { items: FaqItem[] }) {
  return (
    <div className="faq-accordion">
      {items.map((item, index) => (
        <details className="faq-item" key={`${item.category}-${item.question}`}>
          <summary><span className="faq-count">{String(index + 1).padStart(2, '0')}</span><span className="faq-question">{item.question}</span><span className="faq-plus" aria-hidden="true">+</span></summary>
          <div className="faq-answer"><p>{item.answer}</p></div>
        </details>
      ))}
    </div>
  )
}
