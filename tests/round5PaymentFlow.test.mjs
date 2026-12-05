import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { transformSync } from '@swc/core'

/**
 * Round 5, card "Final Touches Part 3 follow-up", 19E: after Stripe reports a
 * milestone payment as succeeded the customer is never shown the payment
 * form again (it reappeared, empty, whenever the confirm call failed), and a
 * milestone marked paid without a recorded charge is shown as "verifying"
 * with a re-check, never plainly as "Paid".
 */

const require = createRequire(import.meta.url)
const paymentPage = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/page.tsx', import.meta.url), 'utf8')
const bookingPage = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')

function fragment(source, start, end, bindings, result) {
  const from = source.indexOf(start)
  assert.ok(from >= 0, `missing ${start}`)
  const body = source.slice(from, source.indexOf(end, from))
  assert.ok(body.length > 0)
  const code = transformSync(`async function run() { ${body}; return ${result}; }`, {
    jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' },
  }).code
  return new Function('require', ...Object.keys(bindings), `${code}; return run();`)(require, ...Object.values(bindings))
}

const runPaymentSuccess = async (responses) => {
  const calls = { pushed: [], clientSecret: [], captured: [], errors: [], loading: [], fetches: 0 }
  const fetch = async () => {
    const next = responses[Math.min(calls.fetches, responses.length - 1)]
    calls.fetches += 1
    if (next instanceof Error) throw next
    return { json: async () => next }
  }
  const handler = await fragment(paymentPage, 'const handlePaymentSuccess = async', 'const handleBackToWizard', {
    fetch,
    API_URL: 'http://api',
    bookingId: 'b1',
    confirming: false,
    setConfirming: () => {},
    setLoading: (value) => calls.loading.push(value),
    setPaymentCaptured: (value) => calls.captured.push(value),
    setClientSecret: (value) => calls.clientSecret.push(value),
    setSlotUnavailable: () => {},
    setError: (value) => calls.errors.push(value),
    getErrorText: (_data, fallback) => fallback,
    t: (key) => key,
    booking: null,
    trackEvent: () => {},
    router: { push: (href) => calls.pushed.push(href) },
    CONFIRM_ATTEMPTS: 3,
    CONFIRM_RETRY_DELAY_MS: 0,
    console: { error: () => {} },
  }, 'handlePaymentSuccess')
  await handler('pi_paid')
  return calls
}

test('19E: a confirmed payment goes to the confirmation page', async () => {
  const calls = await runPaymentSuccess([{ success: true }])
  assert.deepEqual(calls.pushed, ['/bookings/b1/payment/success'])
  assert.deepEqual(calls.captured, [true])
  assert.equal(calls.fetches, 1)
})

test('19E: a failing confirm call is retried and never shows the payment form again', async () => {
  const calls = await runPaymentSuccess([
    new Error('network'),
    { success: false, error: { code: 'PAYMENT_INTENT_MISMATCH' } },
    { success: false, error: { code: 'STRIPE_ERROR' } },
  ])
  assert.equal(calls.fetches, 3)
  // The money is taken: the customer lands on the confirmation (which
  // re-checks the booking's payments), not back on an empty form.
  assert.deepEqual(calls.pushed, ['/bookings/b1/payment/success?recording=1'])
  assert.deepEqual(calls.clientSecret, [''])
  assert.deepEqual(calls.errors, [])
  // CodeRabbit round 5: the initial-loading screen (which hides the
  // "payment received" panel) is never shown while confirming.
  assert.deepEqual(calls.loading, [])
})

test('19E: the payment form is replaced by a "payment received" panel once Stripe succeeded', () => {
  const captured = paymentPage.indexOf(') : paymentCaptured ? (')
  const form = paymentPage.indexOf(') : clientSecret ? (')
  assert.ok(captured > 0 && form > captured)
  // The stored client secret is no longer reused without asking the backend
  // (which checks the open intent with Stripe first).
  assert.doesNotMatch(paymentPage, /setClientSecret\(bookingInfo\.payment\.stripeClientSecret\)/)
  // A page-level error is visible next to the form.
  assert.match(paymentPage, /\{error && clientSecret && !paymentCaptured && \(/)
})

test('19E: a paid milestone without a recorded charge is "verifying", not "Paid"', async () => {
  const plan = [
    { status: 'paid', customerChargeTotalWithVat: 550.81 },
    { status: 'paid', customerChargeTotalWithVat: null },
    { status: 'paid', customerChargeTotalWithVat: 0 },
    { status: 'pending', customerChargeTotalWithVat: null },
  ]
  const unrecorded = await fragment(bookingPage, 'const unrecordedPaidMilestones = useMemo', '// Re-check once per booking load', {
    useMemo: (fn) => fn(), details: { payments: { milestones: plan } }, booking: { milestonePayments: plan },
  }, 'unrecordedPaidMilestones')
  assert.deepEqual(unrecorded, [1])
  assert.match(bookingPage, /isVerifying \? t\("milestones\.verifying"\) : isPaid \? t\("milestones\.paid"\)/)
  assert.match(bookingPage, /\/payments\/reconcile/)
})

test('CodeRabbit round 5: a verifying milestone is not counted as paid in the milestone summary', async () => {
  const milestonePayments = [
    { status: 'paid', workStatus: 'completed' },
    { status: 'paid', workStatus: 'pending' },
    { status: 'pending', workStatus: 'pending' },
  ]
  const totals = await fragment(bookingPage, 'const displayPaid = booking.milestonePayments!.reduce', 'const displayCompleted', {
    booking: { milestonePayments },
    unrecordedPaidMilestones: [1],
    progressAmounts: [121, 242, 363],
  }, '{ displayPaid, displayVerifying }')
  // Before: 363 paid (121 + 242), although 242 is still being verified.
  assert.deepEqual(totals, { displayPaid: 121, displayVerifying: 242 })
  assert.match(bookingPage, /t\("milestones\.verifyingAmount", \{/)
})

test('CodeRabbit round 5: while the payment is still being recorded, the success page keeps its notice', () => {
  const successPage = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/success/page.tsx', import.meta.url), 'utf8')
  assert.match(successPage, /if \(hasQuestions && \(!recording \|\| isRecordedPaymentStatus\(data\.booking\.payment\?\.status\)\)\) \{/)
  assert.match(successPage, /setQuestionsPending\(hasQuestions\)/)
  assert.match(successPage, /questionsPending \|\| error \|\| recording \? '\?postBookingQuestions=true' : ''/)
})

test('CodeRabbit round 5 (review 2): "View booking" waits for the question state', () => {
  const successPage = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/success/page.tsx', import.meta.url), 'utf8')
  assert.match(successPage, /disabled=\{loading\}/)
})

test('CodeRabbit round 5 (review 2): every successful recheck reloads the booking', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /if \(changed\) await refreshBooking\(\)/)
})

test('CodeRabbit round 5 (review 2): no schedule step once the payment is captured', () => {
  const paymentPage = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/page.tsx', import.meta.url), 'utf8')
  assert.match(paymentPage, /\{!checkoutInfo && !paymentCaptured && !confirming && \['quote_accepted', 'payment_pending'\]/)
})

test('CodeRabbit round 5 (review 2): an unconfigured admin schedule shows as 24/7', () => {
  const admin = readFileSync(new URL('../components/AdminAvailability.tsx', import.meta.url), 'utf8')
  assert.match(admin, /weeklySchedule=\{isTwentyFourSeven \? \{\} : availability\}/)
})

test('Point 5: the counter-offer maximum is the backend value', () => {
  assert.match(bookingPage, /maxCounterAmount=\{maxCounterOffer\}/)
  assert.match(bookingPage, /data\?\.data\?\.maxCounterOffer/)
})
