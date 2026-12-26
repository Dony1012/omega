import { useState, type FormEvent } from 'react'
import { Calculator as CalculatorIcon, ChevronDown, Info, RotateCcw } from 'lucide-react'
import { calculatorConfig, opportunityCategories } from '../data/siteConfig'
import { calculateScenario, type ScenarioResult } from '../utils/calculator'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

export function Calculator() {
  const [principal, setPrincipal] = useState(String(calculatorConfig.defaultPrincipal))
  const [assumption, setAssumption] = useState(String(calculatorConfig.defaultAssumptionPercent))
  const [years, setYears] = useState(String(calculatorConfig.defaultYears))
  const [category, setCategory] = useState(opportunityCategories[0].slug)
  const [result, setResult] = useState<ScenarioResult | null>(null)
  const [error, setError] = useState('')

  const handleCalculate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      setResult(calculateScenario({
        principal: Number(principal),
        annualAssumptionPercent: Number(assumption),
        years: Number(years),
      }))
      setError('')
    } catch (caught) {
      setResult(null)
      setError(caught instanceof Error ? caught.message : 'Check your inputs and try again.')
    }
  }

  const reset = () => {
    setPrincipal(String(calculatorConfig.defaultPrincipal))
    setAssumption(String(calculatorConfig.defaultAssumptionPercent))
    setYears(String(calculatorConfig.defaultYears))
    setCategory(opportunityCategories[0].slug)
    setResult(null)
    setError('')
  }

  return (
    <div className="calculator-layout">
      <form className="calculator-form" onSubmit={handleCalculate}>
        <div className="calculator-form-heading"><span className="calculator-mark"><CalculatorIcon size={19} /></span><div><span className="eyebrow">SCENARIO INPUTS</span><h3>Build your own illustration</h3></div></div>
        <label className="form-field" htmlFor="calc-principal">
          <span>Starting amount</span>
          <span className="currency-input"><b>$</b><input id="calc-principal" type="number" inputMode="decimal" min={calculatorConfig.minimumPrincipal} max={calculatorConfig.maximumPrincipal} step="0.01" value={principal} onChange={(event) => setPrincipal(event.target.value)} required /><small>USD</small></span>
        </label>
        <label className="form-field" htmlFor="calc-category">
          <span>Category for exploration</span>
          <span className="select-input"><select id="calc-category" value={category} onChange={(event) => setCategory(event.target.value)}>{opportunityCategories.map((item) => <option key={item.slug} value={item.slug}>{item.category} · not an active offer</option>)}</select><ChevronDown size={16} /></span>
        </label>
        <div className="form-field-row">
          <label className="form-field" htmlFor="calc-assumption">
            <span>Your assumed annual change <small>(not a platform estimate)</small></span>
            <span className="percent-input"><input id="calc-assumption" type="number" min={calculatorConfig.minimumAssumptionPercent} max={calculatorConfig.maximumAssumptionPercent} step="0.1" value={assumption} onChange={(event) => setAssumption(event.target.value)} required /><b>%</b></span>
          </label>
          <label className="form-field" htmlFor="calc-years">
            <span>Illustration period</span>
            <span className="select-input"><select id="calc-years" value={years} onChange={(event) => setYears(event.target.value)}>{[1, 2, 3, 5, 10, 15, 20, 30].map((year) => <option key={year} value={year}>{year} {year === 1 ? 'year' : 'years'}</option>)}</select><ChevronDown size={16} /></span>
          </label>
        </div>
        <div className="calculator-actions"><button className="button button-gold" type="submit">Calculate scenario <CalculatorIcon size={16} /></button><button className="reset-button" type="button" onClick={reset}><RotateCcw size={14} /> Reset</button></div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>

      <section className="calculator-result" aria-live="polite">
        <div className="result-topline"><span>ILLUSTRATIVE SUMMARY</span><span className="result-tag"><i /> USER-DEFINED SCENARIO</span></div>
        {result ? (
          <>
            <p className="result-intro">Based on the assumptions you entered. This is not a forecast or expected investment performance.</p>
            <div className="result-total-label">Illustrative total value</div>
            <strong className="result-total">{money.format(result.estimatedTotal)}</strong>
            <div className="result-breakdown">
              <div><span>Starting principal</span><b>{money.format(result.principal)}</b></div>
              <div><span>Illustrative change</span><b className={result.estimatedReturn < 0 ? 'negative' : ''}>{money.format(result.estimatedReturn)}</b></div>
              <div><span>Assumed annual change</span><b>{assumption}%</b></div>
              <div><span>Illustration period</span><b>{years} {Number(years) === 1 ? 'year' : 'years'}</b></div>
            </div>
          </>
        ) : (
          <div className="result-empty"><span className="result-empty-icon"><CalculatorIcon size={23} /></span><b>Your scenario will appear here</b><p>Enter your own assumptions and calculate. No platform rate or product performance is assumed.</p></div>
        )}
        <div className="result-disclaimer"><Info size={15} /><span>Compounded annually for illustration. Excludes fees, taxes, and market variability. Actual outcomes can be lower, including a loss of principal.</span></div>
      </section>
    </div>
  )
}
