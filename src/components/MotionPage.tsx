import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

const revealTargets = [
  '.announcement',
  '.site-header',
  '.site-footer',
  '.footer-grid > *',
  '.footer-bottom',
  '.hero-section',
  '.section-block',
  '.section-band',
  '.platform-facts',
  '.page-hero',
  '.home-cta',
  '.auth-panel',
  '.admin-login-card',
  '.admin-access-card',
  '.dashboard-header',
  '.admin-header',
  '.dashboard-sidebar',
  '.admin-sidebar',
  '.auth-form > *',
  '.admin-form > *',
  '.calculator-form',
  '.calculator-result',
  '.contact-form-card',
  '.referral-status-card',
  '.highlight-card',
  '.fact-card',
  '.opportunity-card',
  '.principle-card',
  '.value-card',
  '.mission-vision-grid article',
  '.formula-card',
  '.process-step',
  '.legal-sections section',
  '.legal-review-alert',
  '.faq-item',
  '.faq-search',
  '.faq-categories > *',
  '.asset-row',
  '.referral-steps article',
  '.dashboard-metric',
  '.dashboard-card',
  '.investment-plan-card',
  '.admin-metric',
  '.admin-panel',
  '.dashboard-table tbody tr',
  '.admin-table tbody tr',
].join(',')

export function MotionPage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { pathname } = useLocation()
  const pageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const page = pageRef.current
    if (!page || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      return
    }

    let order = 0
    const observed = new WeakSet<Element>()
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('motion-visible')
        observer.unobserve(entry.target)
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' })

    function observeNode(node: Node) {
      if (!(node instanceof Element)) return
      const candidates = [
        ...(node.matches(revealTargets) ? [node] : []),
        ...node.querySelectorAll(revealTargets),
      ]
      for (const element of candidates) {
        if (element.classList.contains('motion-visible') || observed.has(element)) continue
        if (!element.classList.contains('motion-reveal')) {
          element.classList.add('motion-reveal')
          if (element instanceof HTMLElement) {
            element.style.setProperty('--motion-order', String(order % 6))
          }
          order += 1
        }
        observed.add(element)
        observer.observe(element)
      }
    }

    observeNode(page)
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach(observeNode)
      }
    })
    mutations.observe(page, { childList: true, subtree: true })

    return () => {
      mutations.disconnect()
      observer.disconnect()
    }
  }, [pathname])

  return (
    <div key={pathname} ref={pageRef} className={`motion-page ${className}`.trim()}>
      {children}
    </div>
  )
}
