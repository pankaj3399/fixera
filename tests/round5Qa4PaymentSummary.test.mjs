import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

register('./swc-loader.mjs', import.meta.url)

/**
 * Round 5 QA4 (N3): the payment page of milestone 2+ of a quotation booking
 * showed "Quote Amount: €0.00" and "Professional: N/A".
 * - The backend payment-intent response (reused open intent) carried the
 *   professional as a bare id; the page replaced its booking with it.
 * - Customers never receive quoteVersions[].totalAmount, so the quote total
 *   must come from the recorded customerTotals.
 */

const { mergePaymentPageBooking, paymentSummaryQuoteTotals, professionalDisplayName } = await import('../lib/booking/paymentSummary.ts')

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const paymentPage = read('../app/[ctx]/bookings/[id]/payment/page.tsx')

// The customer payload of a quotation version: professional amounts and the
// commission rate withheld, customer totals kept.
const customerVersion = {
  version: 1,
  pricingLines: [{ name: 'Works', vatRate: 21 }],
  milestones: [{ title: 'Deposit' }, { title: 'Phase 2' }],
  customerTotals: { customerNetAmount: 900, vatAmount: 189, totalWithVat: 1089 },
}

test('quote total incl. VAT comes from the recorded customer totals', () => {
  const totals = paymentSummaryQuoteTotals(customerVersion, (net) => net * 1.2)
  assert.deepEqual(totals, { netAmount: 900, vatAmount: 189, total: 1089 })
})

test('no recorded totals and no usable amount: no quote total (never €0.00)', () => {
  assert.equal(paymentSummaryQuoteTotals({ version: 1, pricingLines: [] }), null)
  assert.equal(paymentSummaryQuoteTotals(null), null)
})

test('older payloads with the version amounts still compute a total', () => {
  const totals = paymentSummaryQuoteTotals({ totalAmount: 100, pricingLines: [{ name: 'A', price: 100, vatRate: 21 }] })
  assert.equal(totals.total, 121)
})

test('professional display name: username first, never from a bare id', () => {
  assert.equal(professionalDisplayName({ username: 'qa-c-sophie', name: 'Sophie Dubois', businessInfo: { companyName: 'S BV' } }), 'qa-c-sophie')
  assert.equal(professionalDisplayName({ name: 'Sophie Dubois', businessInfo: { companyName: 'S BV' } }), 'S BV')
  assert.equal(professionalDisplayName('6affedca48f54dba77891f65'), null)
  assert.equal(professionalDisplayName(null), null)
})

test('a response with an unpopulated professional keeps the populated one', () => {
  const previous = { _id: 'b1', professional: { _id: 'p1', username: 'qa-c-sophie' }, project: { _id: 'pr1', title: 'Kitchen' }, status: 'booked' }
  const next = { _id: 'b1', professional: 'p1', project: 'pr1', status: 'in_progress' }
  const merged = mergePaymentPageBooking(previous, next)
  assert.equal(merged.status, 'in_progress')
  assert.equal(merged.professional.username, 'qa-c-sophie')
  assert.equal(merged.project.title, 'Kitchen')
  // A populated response wins; another booking or professional is not merged.
  assert.equal(mergePaymentPageBooking(previous, { ...next, professional: { _id: 'p1', username: 'new' } }).professional.username, 'new')
  assert.equal(mergePaymentPageBooking(previous, { ...next, professional: 'p2' }).professional, 'p2')
  assert.equal(mergePaymentPageBooking(previous, { ...next, _id: 'b2' }).professional, 'p1')
  assert.equal(mergePaymentPageBooking(previous, null), previous)
})

test('the payment page uses the shared summary on the schedule step and the payment form', () => {
  assert.match(paymentPage, /paymentSummaryQuoteTotals\(currentQuoteVersion/)
  assert.equal(paymentPage.match(/renderQuoteSummaryRows\(\)/g)?.length, 2)
  assert.match(paymentPage, /\{isQuotationBooking && renderQuoteSummaryRows\(\)\}/)
  assert.equal(paymentPage.match(/professionalDisplayName\(booking\?\.professional\)/g)?.length, 2)
  assert.match(paymentPage, /mergePaymentPageBooking\(currentBooking, data\.data\?\.booking\)/)
  assert.match(paymentPage, /mergePaymentPageBooking\(booking, data\.data\?\.booking\)/)
  assert.doesNotMatch(paymentPage, /customerPackageTotal \?\? Number\.NaN/)
})
