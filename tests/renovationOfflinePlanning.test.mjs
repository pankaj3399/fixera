import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)
const { collectStep1ComponentErrors, collectStepErrors } = await import('../lib/projectWizardValidation.ts')
const { isOfflineRenovationProject } = await import('../lib/renovationPlanningMode.ts')
const { canReturnToSchedule } = await import('../lib/booking/paymentConfirm.ts')

/**
 * Notion "Renovation RFQ" 2a/2b: a renovation planned offline needs no
 * execution team, and its quotation sets the execution start date, so the
 * customer picks no date after accepting it.
 */
const t = (key) => key
const renovation = (mode, resources = []) => ({
  category: 'Renovation', service: 'Kitchen', title: 'Complete kitchen renovation in Brussels area',
  description: 'x'.repeat(120), distance: { address: 'Main street 1', maxKmRange: 50 },
  intakeMeeting: { resources: ['intake'] }, resources, renovationPlanning: { mode },
})

test('Renovation offline planning: no execution team is required (2a)', () => {
  const offline = renovation('offline')
  assert.ok(!collectStepErrors(1, offline, t).includes('validation.teamMemberExecution'))
  assert.ok(!collectStep1ComponentErrors(offline, null, true, t).includes('validation.executionResourceRenovation'))

  // Fixtract-managed planning (and a project saved before the choice) still needs one.
  for (const mode of ['fixtract', undefined]) {
    assert.ok(collectStepErrors(1, renovation(mode), t).includes('validation.teamMemberExecution'), String(mode))
    assert.ok(collectStep1ComponentErrors(renovation(mode), null, true, t).includes('validation.executionResourceRenovation'), String(mode))
  }
  // Only renovation has an offline mode.
  assert.ok(collectStepErrors(1, { ...offline, category: 'Plumbing' }, t).includes('validation.teamMemberExecution'))
  // The intake team stays required.
  assert.ok(collectStep1ComponentErrors({ ...offline, intakeMeeting: { resources: [] } }, null, true, t).includes('validation.intakeResourceRenovation'))
})

test('Renovation offline planning: the quotation asks the start date instead of a preparation time (2b)', () => {
  assert.equal(isOfflineRenovationProject({ category: 'Renovation', renovationPlanning: { mode: 'offline' } }), true)
  assert.equal(isOfflineRenovationProject({ category: 'renovation', renovationPlanning: { mode: 'fixtract' } }), false)
  assert.equal(isOfflineRenovationProject({ category: 'Renovation' }), false)
  assert.equal(isOfflineRenovationProject({ category: 'Painting', renovationPlanning: { mode: 'offline' } }), false)

  const wizard = readFileSync(new URL('../components/quotation/QuotationWizard.tsx', import.meta.url), 'utf8')
  assert.match(wizard, /executionStartDate: form\.executionStartDate/)
  assert.match(wizard, /: \{ preparationDuration: form\.preparationDuration \}/)
  const page = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')
  assert.equal(page.match(/offlinePlanning=\{isOfflineRenovationProject\(booking\.project\)\}/g)?.length, 4)
  for (const locale of ['en', 'nl', 'fr']) {
    const quotation = JSON.parse(readFileSync(new URL(`../messages/${locale}/quotation.json`, import.meta.url), 'utf8'))
    for (const key of ['executionStartLabel', 'executionStartHint']) assert.ok(quotation.wizard[key], `${locale} ${key}`)
    for (const key of ['executionStartRequired', 'executionStartFuture']) assert.ok(quotation.wizard.validation[key], `${locale} ${key}`)
  }
})

test('Renovation offline planning: the payment page never sends the customer back to pick a date (2b)', () => {
  const base = { isCheckout: false, paymentCaptured: false, confirming: false, bookingStatus: 'quote_accepted', milestonePayments: [] }
  assert.equal(canReturnToSchedule(base), true)
  assert.equal(canReturnToSchedule({ ...base, startDateSetByQuote: true }), false)
  const payment = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/page.tsx', import.meta.url), 'utf8')
  assert.match(payment, /startDateSetByQuote: Boolean\(currentQuoteVersion\?\.executionStartDate\)/)
})
