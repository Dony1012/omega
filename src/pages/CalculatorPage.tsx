import { Info, ShieldAlert } from 'lucide-react'
import { Calculator } from '../components/Calculator'
import { PageHero } from '../components/PageHero'

export function CalculatorPage() {
  return (
    <>
      <PageHero eyebrow="EARNINGS CALCULATOR" title={<>A scenario tool,<br /><em>not a forecast.</em></>} description="Explore the effect of assumptions you choose. This calculator does not use a product rate, market data, or Omega Empire performance information." />
      <section className="section-wrap section-block calculator-page">
        <div className="calculator-page-note"><Info size={17} /><span><b>Educational illustration only.</b> No investment return or rate has been published. You supply the assumed annual change.</span></div>
        <Calculator />
        <div className="calculator-explainer">
          <div><h2>How the illustration works</h2><p>The tool applies the user-entered annual percentage as a compound rate to the starting amount for the selected number of years. It is a mathematical example, not a prediction of financial performance.</p></div>
          <div className="formula-card"><span>FORMULA</span><code>amount × (1 + rate)<sup>years</sup></code><small>Annual compounding · fees and taxes excluded</small></div>
        </div>
        <div className="risk-callout"><ShieldAlert size={18} /><p>Investment values can fall as well as rise. You may lose some or all of your principal. Actual costs, taxes, liquidity, timing, and market conditions may materially affect results.</p></div>
      </section>
    </>
  )
}
