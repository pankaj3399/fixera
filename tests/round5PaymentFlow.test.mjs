import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import {
  canReturnToSchedule,
  confirmCapturedPayment,
  paymentPanel,
  paymentSuccessHref,
  showPaymentFormError,
} from '../lib/booking/paymentConfirm.ts'
import { milestoneBadge, milestonePaymentTotals, unrecordedPaidMilestoneIndexes } from '../lib/booking/milestoneVerification.ts'
import { opensQuestionsAtOnce, viewBookingHref } from '../lib/booking/paymentSuccess.ts'

/**
 * Round 5, card "Final Touches Part 3 follow-up", 19E: after Stripe reports a
 * milestone payment as succeeded the customer never sees the payment form
 * again, and a milestone marked paid without a recorded charge is shown as
 * "verifying", never plainly as "Paid".
 *
 * Each behavior is a check that takes an implementation. It runs against the
 * real module, and against a double of the pre-round-5 code, where it must
 * fail. The doubles follow the code before 93e42ee and 2b2a50d.
 */

const paymentPageSource = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/page.tsx', import.meta.url), 'utf8')
const bookingPageSource = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')
const successPageSource = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/success/page.tsx', import.meta.url), 'utf8')

const fakeFetch = (responses) => {
  const calls = []
  const fetch = async (url, init) => {
    const next = responses[Math.min(calls.length, responses.length - 1)]
    calls.push({ url, body: JSON.parse(init.body) })
    if (next instanceof Error) throw next
    return { json: async () => next }
  }
  return { fetch, calls }
}

const real = {
  /** The page after Stripe succeeded: captured, client secret cleared, confirm called. */
  async afterStripeSuccess(responses, { staleClientSecret = '' } = {}) {
    const { fetch, calls } = fakeFetch(responses)
    const sleeps = []
    const outcome = await confirmCapturedPayment({
      apiUrl: 'http://api', bookingId: 'b1', paymentIntentId: 'pi_paid', fetch,
      sleep: async (ms) => { sleeps.push(ms) },
    })
    const href = outcome.kind === 'slot_unavailable' ? null : paymentSuccessHref('b1', outcome.kind)
    const panel = paymentPanel({ paymentStatus: 'pending', paymentCaptured: outcome.kind !== 'slot_unavailable', clientSecret: staleClientSecret })
    return { outcome: outcome.kind, href, panel, fetches: calls.length, sleeps, calls }
  },
  unrecorded: unrecordedPaidMilestoneIndexes,
  badge: milestoneBadge,
  totals: milestonePaymentTotals,
  canReturnToSchedule,
}

// Pre-round-5 double: one confirm call; any failure shows an error and the
// payment form again; payment_intent_unexpected_state went to success.
const legacy = {
  async afterStripeSuccess(responses, { staleClientSecret = 'cs_old' } = {}) {
    const { fetch, calls } = fakeFetch(responses)
    let outcome
    try {
      const data = await (await fetch('http://api/api/stripe/payment/confirm', { body: '{}' })).json()
      if (data.success || data.error?.code === 'payment_intent_unexpected_state') outcome = 'confirmed'
      else if (data.error?.code === 'SLOT_UNAVAILABLE') outcome = 'slot_unavailable'
      else outcome = 'form_error'
    } catch {
      outcome = 'form_error'
    }
    const href = outcome === 'confirmed' ? '/bookings/b1/payment/success' : null
    const panel = outcome === 'form_error' && staleClientSecret ? 'form' : 'other'
    return { outcome, href, panel, fetches: calls.length, sleeps: [], calls }
  },
  unrecorded: () => [],
  badge: (status) => (status === 'paid' ? 'paid' : 'unpaid'),
  totals: (milestones, amounts) => ({
    paid: milestones.reduce((sum, m, i) => (m.status === 'paid' ? sum + (amounts[i] || 0) : sum), 0),
    verifying: 0,
  }),
  canReturnToSchedule: (s) => !s.isCheckout && ['quote_accepted', 'payment_pending'].includes(s.bookingStatus || '') &&
    !s.milestonePayments?.some((m) => m.status === 'paid'),
}

// A round-5 style retry loop that ignores SLOT_UNAVAILABLE: it would send a
// refunded customer to the success page.
const retryIgnoringSlot = {
  ...real,
  async afterStripeSuccess(responses) {
    const masked = responses.map((r) => (r?.error?.code === 'SLOT_UNAVAILABLE' ? { success: false, error: { code: 'STRIPE_ERROR' } } : r))
    return real.afterStripeSuccess(masked)
  },
}

const checks = {
  async confirmedGoesToSuccess(impl) {
    const r = await impl.afterStripeSuccess([{ success: true }])
    assert.equal(r.outcome, 'confirmed')
    assert.equal(r.href, '/bookings/b1/payment/success')
    assert.equal(r.fetches, 1)
  },
  async failedConfirmRetriesAndRedirectsToRecording(impl) {
    const r = await impl.afterStripeSuccess([
      new Error('network'),
      { success: false, error: { code: 'PAYMENT_INTENT_MISMATCH' } },
      { success: false, error: { code: 'STRIPE_ERROR' } },
    ])
    assert.equal(r.fetches, 3)
    assert.deepEqual(r.sleeps, [1500, 3000])
    assert.equal(r.outcome, 'recording')
    assert.equal(r.href, '/bookings/b1/payment/success?recording=1')
  },
  async confirmSucceedsOnRetry(impl) {
    const r = await impl.afterStripeSuccess([{ success: false }, { success: true }])
    assert.equal(r.fetches, 2)
    assert.equal(r.href, '/bookings/b1/payment/success')
  },
  async neverShowsTheFormAgain(impl) {
    // Even with a client secret still in state, every failure ends on the
    // "payment received" panel and a redirect.
    for (const responses of [[new Error('down')], [{ success: false }], [{ success: false, error: { code: 'payment_intent_unexpected_state' } }]]) {
      const r = await impl.afterStripeSuccess(responses, { staleClientSecret: 'cs_old' })
      assert.notEqual(r.panel, 'form')
      assert.equal(r.panel, 'received')
      assert.ok(r.href, 'the page always navigates away')
    }
  },
  async unexpectedStateIsRecordingWithoutRetry(impl) {
    const r = await impl.afterStripeSuccess([{ success: false, error: { code: 'payment_intent_unexpected_state' } }])
    assert.equal(r.fetches, 1)
    assert.equal(r.href, '/bookings/b1/payment/success?recording=1')
  },
  async slotUnavailableStops(impl) {
    const r = await impl.afterStripeSuccess([new Error('network'), { success: false, error: { code: 'SLOT_UNAVAILABLE' } }])
    assert.equal(r.outcome, 'slot_unavailable')
    assert.equal(r.fetches, 2)
    assert.equal(r.href, null)
  },
  unrecordedIsVerifying(impl) {
    const plan = [
      { status: 'paid', customerChargeTotalWithVat: 550.81 },
      { status: 'paid', customerChargeTotalWithVat: null },
      { status: 'paid', customerChargeTotalWithVat: 0 },
      { status: 'pending', customerChargeTotalWithVat: null },
    ]
    const unrecorded = impl.unrecorded(plan, plan)
    assert.deepEqual(unrecorded, [1])
    assert.deepEqual(plan.map((m, i) => impl.badge(m.status, i, unrecorded)), ['paid', 'verifying', 'paid', 'unpaid'])
    // A plan for another milestone layout is not matched by index.
    assert.deepEqual(impl.unrecorded(plan, plan.slice(1)), [])
  },
  verifyingNotCountedAsPaid(impl) {
    const milestones = [{ status: 'paid' }, { status: 'paid' }, { status: 'pending' }]
    // Before: 363 paid (121 + 242), although 242 is still being verified.
    assert.deepEqual(impl.totals(milestones, [121, 242, 363], [1]), { paid: 121, verifying: 242 })
  },
  noScheduleStepOnceCaptured(impl) {
    const base = { isCheckout: false, bookingStatus: 'payment_pending', milestonePayments: [{ status: 'pending' }] }
    assert.equal(impl.canReturnToSchedule({ ...base, paymentCaptured: false, confirming: false }), true)
    assert.equal(impl.canReturnToSchedule({ ...base, paymentCaptured: true, confirming: false }), false)
    assert.equal(impl.canReturnToSchedule({ ...base, paymentCaptured: false, confirming: true }), false)
    assert.equal(impl.canReturnToSchedule({ ...base, paymentCaptured: false, confirming: false, milestonePayments: [{ status: 'paid' }] }), false)
    assert.equal(impl.canReturnToSchedule({ ...base, isCheckout: true, paymentCaptured: false, confirming: false }), false)
  },
}

test('19E: confirm calls fetch unbound, as the browser requires', async () => {
  // Like window.fetch in a browser: any `this` other than undefined or the
  // global object throws "Illegal invocation".
  let calls = 0
  const browserLikeFetch = function (url, init) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
    calls += 1
    return Promise.resolve({ json: async () => ({ success: true }) })
  }
  const outcome = await confirmCapturedPayment({
    apiUrl: 'http://api', bookingId: 'b1', paymentIntentId: 'pi_paid', fetch: browserLikeFetch,
    sleep: async () => {},
  })
  assert.deepEqual(outcome, { kind: 'confirmed' })
  assert.equal(calls, 1)
})

test('19E: a confirmed payment goes to the confirmation page', () => checks.confirmedGoesToSuccess(real))
test('19E: a failing confirm call is retried, then goes to ?recording=1', () => checks.failedConfirmRetriesAndRedirectsToRecording(real))
test('19E: a confirm that succeeds on retry goes to the plain confirmation', () => checks.confirmSucceedsOnRetry(real))
test('19E: the payment form never shows again after Stripe succeeded', () => checks.neverShowsTheFormAgain(real))
test('19E: payment_intent_unexpected_state is not retried and goes to ?recording=1', () => checks.unexpectedStateIsRecordingWithoutRetry(real))
test('FT2-4B: SLOT_UNAVAILABLE stops the retries and leaves no redirect', () => checks.slotUnavailableStops(real))
test('19E: a paid milestone without a recorded charge is "verifying", not "Paid"', () => checks.unrecordedIsVerifying(real))
test('CodeRabbit round 5: a verifying milestone is not counted as paid', () => checks.verifyingNotCountedAsPaid(real))
test('CodeRabbit round 5 (review 2): no schedule step once the payment is captured', () => checks.noScheduleStepOnceCaptured(real))

test('fail-before: each check fails against the pre-round-5 behavior', async () => {
  for (const name of [
    'failedConfirmRetriesAndRedirectsToRecording',
    'confirmSucceedsOnRetry',
    'neverShowsTheFormAgain',
    'unexpectedStateIsRecordingWithoutRetry',
    'slotUnavailableStops',
    'unrecordedIsVerifying',
    'verifyingNotCountedAsPaid',
    'noScheduleStepOnceCaptured',
  ]) {
    await assert.rejects(async () => checks[name](legacy), assert.AssertionError, `${name} should fail on the pre-round-5 double`)
  }
  // Unchanged behavior: the pre-round-5 code already confirmed on success.
  await checks.confirmedGoesToSuccess(legacy)
  // A retry loop that ignores SLOT_UNAVAILABLE would redirect a refunded customer.
  await assert.rejects(async () => checks.slotUnavailableStops(retryIgnoringSlot), assert.AssertionError)
})

test('19E: a page error shows next to the form only, never over the received panel', () => {
  assert.equal(showPaymentFormError({ error: 'Card declined', clientSecret: 'cs', paymentCaptured: false }), true)
  assert.equal(showPaymentFormError({ error: 'Card declined', clientSecret: 'cs', paymentCaptured: true }), false)
  assert.equal(showPaymentFormError({ error: 'Card declined', clientSecret: '', paymentCaptured: false }), false)
  assert.equal(paymentPanel({ paymentStatus: 'completed', paymentCaptured: true, clientSecret: 'cs' }), 'already_paid')
  assert.equal(paymentPanel({ paymentStatus: 'pending', paymentCaptured: false, clientSecret: 'cs' }), 'form')
})

test('CodeRabbit round 5: while the payment is being recorded, the success page keeps its notice', () => {
  assert.equal(opensQuestionsAtOnce({ hasQuestions: true, recording: false, paymentStatus: 'pending' }), true)
  assert.equal(opensQuestionsAtOnce({ hasQuestions: true, recording: true, paymentStatus: 'pending' }), false)
  assert.equal(opensQuestionsAtOnce({ hasQuestions: true, recording: true, paymentStatus: 'authorized' }), true)
  assert.equal(opensQuestionsAtOnce({ hasQuestions: false, recording: false, paymentStatus: 'completed' }), false)
  assert.equal(viewBookingHref('b1', { questionsPending: false, error: false, recording: true }), '/bookings/b1?postBookingQuestions=true')
  assert.equal(viewBookingHref('b1', { questionsPending: false, error: true, recording: false }), '/bookings/b1?postBookingQuestions=true')
  assert.equal(viewBookingHref('b1', { questionsPending: false, error: false, recording: false }), '/bookings/b1')
})

// Wiring: the pages call the modules above. These are source checks because
// the pages are large client components with no logic of their own here.
test('the payment, booking and success pages use the shared payment modules', () => {
  assert.match(paymentPageSource, /await confirmCapturedPayment\(/)
  assert.match(paymentPageSource, /router\.push\(paymentSuccessHref\(bookingId, outcome\.kind\)\)/)
  assert.match(paymentPageSource, /panel === 'received' \?/)
  assert.ok(paymentPageSource.indexOf("panel === 'received' ?") < paymentPageSource.indexOf("panel === 'form' ?"))
  assert.match(paymentPageSource, /canReturnToSchedule\(\{/)
  // The stored client secret is not reused without asking the backend.
  assert.doesNotMatch(paymentPageSource, /setClientSecret\(bookingInfo\.payment\.stripeClientSecret\)/)
  assert.match(bookingPageSource, /unrecordedPaidMilestoneIndexes\(/)
  assert.match(bookingPageSource, /milestoneProgress\(/)
  assert.match(bookingPageSource, /milestoneBadge\(/)
  assert.match(bookingPageSource, /\/payments\/reconcile/)
  assert.match(successPageSource, /opensQuestionsAtOnce\(/)
  assert.match(successPageSource, /viewBookingHref\(/)
})

// Source-text checks kept where there is no logic to import: JSX attributes
// and a removed condition.
test('CodeRabbit round 5 (review 2): "View booking" waits for the question state', () => {
  assert.match(successPageSource, /disabled=\{loading\}/)
})

test('CodeRabbit round 5 (review 2): every successful recheck reloads the booking', () => {
  assert.doesNotMatch(bookingPageSource, /if \(changed\) await refreshBooking\(\)/)
})

test('CodeRabbit round 5 (review 2): an unconfigured admin schedule shows as 24/7', () => {
  const admin = readFileSync(new URL('../components/AdminAvailability.tsx', import.meta.url), 'utf8')
  assert.match(admin, /weeklySchedule=\{isTwentyFourSeven \? \{\} : availability\}/)
})

test('Point 5: the counter-offer maximum is the backend value', () => {
  assert.match(bookingPageSource, /maxCounterAmount=\{maxCounterOffer\}/)
  assert.match(bookingPageSource, /data\?\.data\?\.maxCounterOffer/)
})
