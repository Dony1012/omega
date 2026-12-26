import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('CSV export', () => {
  it('quotes cells and neutralizes spreadsheet formulas', () => {
    expect(toCsv(['Reference', 'Reason'], [['=1+1', 'Bank said "retry"']]))
      .toBe('"Reference","Reason"\r\n"\'=1+1","Bank said ""retry"""')
  })

  it('neutralizes formula prefixes after whitespace', () => {
    expect(toCsv(['Value'], [['  @SUM(1,2)']])).toBe('"Value"\r\n"\'  @SUM(1,2)"')
  })
})
