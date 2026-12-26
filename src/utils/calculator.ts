import { calculatorConfig } from '../data/siteConfig'

export interface ScenarioInput {
  principal: number
  annualAssumptionPercent: number
  years: number
}

export interface ScenarioResult {
  principal: number
  estimatedReturn: number
  estimatedTotal: number
}

export function calculateScenario(input: ScenarioInput): ScenarioResult {
  const { principal, annualAssumptionPercent, years } = input

  if (!Number.isFinite(principal)
    || principal < calculatorConfig.minimumPrincipal
    || principal > calculatorConfig.maximumPrincipal) {
    throw new RangeError('Enter an amount within the configured calculator limits.')
  }
  if (!Number.isFinite(annualAssumptionPercent)
    || annualAssumptionPercent < calculatorConfig.minimumAssumptionPercent
    || annualAssumptionPercent > calculatorConfig.maximumAssumptionPercent) {
    throw new RangeError('Enter an annual assumption from -100% to 100%.')
  }
  if (!Number.isFinite(years)
    || years < calculatorConfig.minimumYears
    || years > calculatorConfig.maximumYears) {
    throw new RangeError('Choose a duration from 1 to 30 years.')
  }

  const estimatedTotal = Math.round(principal * (1 + annualAssumptionPercent / 100) ** years * 100) / 100

  return {
    principal,
    estimatedReturn: estimatedTotal - principal,
    estimatedTotal,
  }
}
