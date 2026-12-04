import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyCountryDefaultVat, defaultQuotationVatOption } from '../lib/quotationVat.ts'

// Round 5, Final Touches Part 4 item 6: standard VAT is the default quote
// line rate, and milestones 2+ default to "due when the milestone starts".

// The API sorts by ascending rate, so reduced comes first.
const BE_OPTIONS = [
  { rate: 6, country: 'BE', label: '6% reduced VAT', reverseCharge: false, source: 'reduced' },
  { rate: 21, country: 'BE', label: '21% standard VAT', reverseCharge: false, source: 'standard' },
]

test('the default VAT option is the standard rate, not the first (reduced) one', () => {
  assert.equal(defaultQuotationVatOption(BE_OPTIONS).rate, 21)
  assert.equal(defaultQuotationVatOption(BE_OPTIONS).source, 'standard')
})

test('single-option lists (reverse charge, no country) keep their only option', () => {
  const rc = [{ rate: 0, country: 'BE', label: 'Reverse charge', reverseCharge: true, source: 'b2b_exempt' }]
  assert.equal(defaultQuotationVatOption(rc), rc[0])
  assert.equal(defaultQuotationVatOption([]), undefined)
})

test('unrated lines get the standard rate when the country options load', () => {
  const lines = [{ vatRate: 0, vatCountry: '', vatLabel: 'Enter VAT', vatRateMode: 'custom', vatRateExplicitlyEntered: false }]
  const [line] = applyCountryDefaultVat(lines, defaultQuotationVatOption(BE_OPTIONS), BE_OPTIONS)
  assert.equal(line.vatRate, 21)
  assert.equal(line.vatLabel, '21% standard VAT')
})

test('the quotation wizard uses the standard default and milestone-start for new milestones', () => {
  const source = readFileSync(new URL('../components/quotation/QuotationWizard.tsx', import.meta.url), 'utf8')
  const empty = source.slice(source.indexOf('const EMPTY_MILESTONE'), source.indexOf('const FIRST_MILESTONE'))
  assert.match(empty, /dueCondition: 'on_milestone_start'/)
  assert.match(source, /const FIRST_MILESTONE[\s\S]*?dueCondition: 'on_start'/)
  assert.doesNotMatch(source, /vatRateOptions\[0\]|parsed\.options\[0\]|effectiveVatRateOptions\[0\]/)
  assert.equal((source.match(/defaultQuotationVatOption\(/g) || []).length, 3)
})
