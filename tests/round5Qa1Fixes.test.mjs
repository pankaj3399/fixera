import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

/**
 * Round 5, QA1 staging findings on the partial-refund work:
 * - N1: the payment page of an already paid booking/milestone said
 *   "Redirecting to confirmation page…" and never redirected;
 * - N2: "A partial refund has been issuedon 04/12/2026";
 * - F3: the refund offer is the cash the customer gets back, incl. VAT, and
 *   every form validates the backend's maximum;
 * - F2 / N4: admin retry and adjusted payout of a partially refunded payment.
 */

const { isCheckoutAlreadyPaid, isNoMilestoneDue, paidCheckoutRedirect } = await import('../lib/booking/paidCheckoutRedirect.ts')

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const paymentPage = read('../app/[ctx]/bookings/[id]/payment/page.tsx')
const bookingPage = read('../app/[ctx]/(pages)/bookings/[id]/page.tsx')
const adminPayments = read('../app/[ctx]/(pages)/admin/payments/page.tsx')
const refundPanel = read('../components/dashboard/RefundRequestsPanel.tsx')
const refundActions = read('../components/booking/RefundRequestActions.tsx')
const paymentsPanel = read('../components/booking/details/PaymentsPanel.tsx')
const messages = (locale, file) => JSON.parse(read(`../messages/${locale}/${file}.json`))

test('N1: an already paid checkout redirects: confirmation when all is paid, else the booking page', () => {
  assert.equal(isCheckoutAlreadyPaid({ payment: { status: 'authorized' } }), true)
  assert.equal(isCheckoutAlreadyPaid({ payment: { status: 'completed' } }), true)
  assert.equal(isCheckoutAlreadyPaid({ payment: { status: 'pending' } }), false)
  assert.equal(isCheckoutAlreadyPaid(null), false)
  assert.equal(paidCheckoutRedirect('b1', { payment: { status: 'authorized' } }), '/bookings/b1/payment/success')
  assert.equal(
    paidCheckoutRedirect('b1', { milestonePayments: [{ status: 'paid' }, { status: 'paid' }] }),
    '/bookings/b1/payment/success',
  )
  // BK-2026-000086: milestone 1 paid, milestone 2 not due yet.
  assert.equal(
    paidCheckoutRedirect('b1', { milestonePayments: [{ status: 'paid' }, { status: 'pending' }] }),
    '/bookings/b1',
  )
})

test('N1: NO_MILESTONE_DUE from the backend is recognised and leaves the page', () => {
  assert.equal(isNoMilestoneDue({ success: false, error: { code: 'NO_MILESTONE_DUE' } }), true)
  assert.equal(isNoMilestoneDue({ code: 'NO_MILESTONE_DUE' }), true)
  assert.equal(isNoMilestoneDue({ error: { code: 'PAYMENT_PROCESSING' } }), false)
  assert.equal(isNoMilestoneDue(null), false)
  assert.match(paymentPage, /if \(isNoMilestoneDue\(data\)\) \{\s*router\.replace\(paidCheckoutRedirect\(currentBookingId, currentBooking\)\)/)
  // The "already completed" panel now really redirects once nothing loads.
  assert.match(paymentPage, /const showsAlreadyPaid = isCheckoutAlreadyPaid\(booking\) && !paymentCaptured/)
  assert.match(paymentPage, /router\.replace\(paidCheckoutRedirect\(bookingId, booking\)\);\s*\}, PAID_CHECKOUT_REDIRECT_DELAY_MS\)/)
})

test('N2: the partial refund notice has a space before the date', () => {
  assert.match(bookingPage, /<>\{' '\}\{t\("refund\.onDate"/)
})

test('F3: refund offer texts say the amount is incl. VAT (en/nl/fr)', () => {
  const vat = { en: /incl\. VAT/, nl: /incl\. btw/, fr: /TVA incluse/ }
  for (const [locale, pattern] of Object.entries(vat)) {
    const widgets = messages(locale, 'dashboardWidgets').refundRequests
    for (const key of ['counterPlaceholder', 'counterRange', 'counterOfferSent', 'counterHint']) {
      assert.match(widgets[key], pattern, `${locale} dashboardWidgets.refundRequests.${key}`)
    }
    assert.match(messages(locale, 'checkout').refundOffer.counterOfferBody, pattern, `${locale} refundOffer.counterOfferBody`)
    const bookings = messages(locale, 'bookings')
    assert.match(bookings.cancellationRequest.counterOffer, pattern, `${locale} cancellationRequest.counterOffer`)
    assert.match(bookings.cancellationRequest.refundAmount, pattern, `${locale} cancellationRequest.refundAmount`)
  }
  assert.match(refundActions, /t\('refundRequests\.counterHint'\)/)
})

test('F3: the dashboard refund panel validates the backend maximum, not the booking amount', () => {
  assert.match(refundPanel, /maxAmount=\{typeof req\.maxCounterOffer === 'number' \? req\.maxCounterOffer : price\}/)
})

test('F2 / N4: admin can retry a partially refunded payout and sees the adjusted payout', () => {
  assert.match(adminPayments, /p\.status === "partially_refunded" && !p\.stripeTransferId && getTransferStatus\(p\) !== "succeeded"/)
  assert.match(adminPayments, /Payout after refund:/)
  assert.match(paymentsPanel, /record\.professionalPayoutAfterRefund != null/)
  for (const locale of ['en', 'nl', 'fr']) {
    assert.ok(messages(locale, 'bookings').details.fields.professionalPayoutAfterRefund, `${locale} details.fields.professionalPayoutAfterRefund`)
  }
})

test('CodeRabbit round 5: the release dialog shows the adjusted payout of a partially refunded payment', () => {
  assert.match(adminPayments, /captureDialogPayment\.status === "partially_refunded"\n\s+\? captureDialogPayment\.professionalPayoutAfterRefund \?\? captureDialogPayment\.professionalPayout\n\s+: captureDialogPayment\.professionalPayout/)
  // A release with nothing left to pay is settled, not a failed transfer.
  const noTransfer = adminPayments.indexOf('payload.data?.noTransferDue === true')
  const failed = adminPayments.indexOf('const transferSucceeded = payload.data?.transferSucceeded === true')
  assert.ok(noTransfer > 0 && failed > noTransfer)
})

test('CodeRabbit round 5: half-hour calendar windows keep their minutes in the time labels', () => {
  const calendar = read('../components/calendar/WeeklyAvailabilityCalendar.tsx')
  assert.match(calendar, /const label = `\$\{String\(hour\)\.padStart\(2, '0'\)\}:\$\{String\(minutes % 60\)\.padStart\(2, '0'\)\}`/)
  const label = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  assert.deepEqual([510, 570, 600].map(label), ['08:30', '09:30', '10:00'])
})
