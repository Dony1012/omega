import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Search, ShieldAlert } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { OpportunityCard } from '../components/OpportunityCard'
import { PageHero } from '../components/PageHero'
import { opportunityCategories, opportunityFilters } from '../data/siteConfig'

export function OpportunitiesPage() {
  const [filter, setFilter] = useState<(typeof opportunityFilters)[number]>('All packages')
  const [search, setSearch] = useState('')

  const filtered = useMemo(() => opportunityCategories.filter((item) => {
    const matchesCategory = filter === 'All packages' || item.category === filter
    const term = search.trim().toLocaleLowerCase()
    const matchesSearch = !term || `${item.name} ${item.category} ${item.description}`.toLocaleLowerCase().includes(term)
    return matchesCategory && matchesSearch
  }), [filter, search])

  return (
    <>
      <PageHero eyebrow="INVESTMENT PACKAGES" title={<>Compare three packages.<br /><em>Review the terms.</em></>} description="Only the following three package configurations are presented. No package return, fee, or benefit is published until the owner approves it." />
      <section className="section-wrap section-block listing-section">
        <div className="listing-warning"><ShieldAlert size={18} /><div><b>Investment services are not currently available</b><p>The three fixed amounts are package configurations only. They are not an offer, guaranteed return, or invitation to send funds.</p></div></div>
        <div className="listing-controls">
          <div className="filter-tabs" role="group" aria-label="Filter by category">{opportunityFilters.map((item) => <button key={item} type="button" className={filter === item ? 'filter-tab selected' : 'filter-tab'} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}</div>
          <label className="search-field"><Search size={16} /><span className="sr-only">Search categories</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search categories" /></label>
        </div>
        {filtered.length > 0 ? <div className="opportunity-grid listing-grid">{filtered.map((item) => <OpportunityCard key={item.slug} opportunity={item} />)}</div> : <div className="no-results"><Search size={20} /><b>No packages found</b><p>Try a different search or package filter.</p><button className="text-arrow" onClick={() => { setSearch(''); setFilter('All packages') }}>Clear filters <ArrowRight size={14} /></button></div>}
      </section>
    </>
  )
}

export function OpportunityDetailsPage() {
  const { slug } = useParams()
  const item = opportunityCategories.find((category) => category.slug === slug)
  if (!item) return <OpportunityNotFound />
  const Icon = item.icon

  return (
    <>
      <PageHero eyebrow={item.category.toUpperCase()} title={<>{item.name}.<br /><em>Category information.</em></>} description={item.description}>
        <span className="status-pill"><i />Not an active offer</span>
      </PageHero>
      <section className="section-wrap section-block opportunity-detail">
        <Link className="back-link" to="/investment-opportunities"><ArrowLeft size={15} />All categories</Link>
        <div className="detail-layout">
          <div className="detail-main">
            <span className="detail-icon"><Icon size={24} /></span><div className="eyebrow"><span className="eyebrow-rule" />INFORMATIONAL CATEGORY</div>
            <h2>{item.name}</h2><p>{item.terms}</p>
            <div className="listing-warning"><ShieldAlert size={18} /><div><b>Not available for investment</b><p>This page describes a potential information category only. It is not a product, recommendation, invitation, or offer.</p></div></div>
          </div>
          <aside className="detail-facts">
            <span className="detail-facts-title">PACKAGE DETAILS</span>
            <div><span>Package</span><b>{item.name}</b></div>
            <div><span>Required amount</span><b>${item.requiredAmount}</b></div>
            <div><span>Risk classification</span><b>{item.risk}</b></div>
            <div><span>Investment duration</span><b>{item.duration ?? 'Owner approval required'}</b></div>
            <div><span>Approved benefits</span><b>{item.benefits}</b></div>
            <div><span>Fees</span><b>{item.fees}</b></div>
            <div><span>Terms</span><b>{item.terms}</b></div>
            <div><span>Availability</span><b className="text-muted">Not published</b></div>
          </aside>
        </div>
        <div className="detail-disclaimer">Product information is centrally configured and intentionally contains no assumed returns, amounts, dates, fees, or performance claims.</div>
      </section>
    </>
  )
}

function OpportunityNotFound() {
  return <section className="not-found"><span className="eyebrow">CATEGORY NOT FOUND</span><h1>This page is not available.</h1><p>The category may have moved or may not be published.</p><Link className="button button-gold" to="/investment-opportunities">Browse categories <ArrowRight size={15} /></Link></section>
}

