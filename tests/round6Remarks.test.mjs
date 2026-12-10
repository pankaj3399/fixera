import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'

// paymentOversight.ts resolves `@/` imports.
register('./swc-loader.mjs', import.meta.url)

const { milestoneRecheckNotice } = await import('../lib/booking/milestoneVerification.ts')
const { currentPayout, overviewPayout } = await import('../lib/booking/overviewPayout.ts')
const { groupMilestoneRows, milestoneLabel, platformTopUp, refundSummary, vatSummary } = await import('../lib/admin/paymentOversight.ts')

/**
 * Client remarks round 6. Each test names the remark it covers.
 */

test('recheck payment: a milestone still verifying after the reload is never reported as recorded (BK-2026-000152)', () => {
  // The backend found nothing to change, but the reloaded booking still shows one milestone as verifying.
  assert.equal(milestoneRecheckNotice({ recorded: [], reopened: [], unresolved: [] }, 1, false), 'stillVerifying')
  assert.equal(milestoneRecheckNotice({ recorded: [], reopened: [], unresolved: [] }, 0, false), 'nothing')
  assert.equal(milestoneRecheckNotice({ unresolved: [1] }, 1, false), 'unresolved')
  assert.equal(milestoneRecheckNotice({ recorded: [1] }, 0, false), 'recorded')
  assert.equal(milestoneRecheckNotice({ currentIntentSettled: true }, 0, false), 'recorded')
  assert.equal(milestoneRecheckNotice({ reopened: [1] }, 0, false), 'reopened')
  // The reload failed: refreshBooking already reports it, so no claim either way.
  assert.equal(milestoneRecheckNotice({}, null, false), null)
})

test('recheck payment: the silent check on load only reports a change', () => {
  assert.equal(milestoneRecheckNotice({}, 1, true), null)
  assert.equal(milestoneRecheckNotice({ unresolved: [0] }, 1, true), null)
  assert.equal(milestoneRecheckNotice({ recorded: [0] }, 0, true), 'recorded')
  assert.equal(milestoneRecheckNotice({ reopened: [0] }, 0, true), 'reopened')
})

test('booking overview: a milestone booking shows the sum of the current payouts and the latest payout date', () => {
  const records = [
    { kind: 'milestone', status: 'completed', professionalPayout: 300, timestamps: { transferredAt: '2026-11-20T10:00:00.000Z' } },
    // Partially refunded: the reduced payout counts, not the original one.
    { kind: 'milestone', status: 'partially_refunded', professionalPayout: 500, professionalPayoutAfterRefund: 250, timestamps: { transferredAt: '2026-12-02T15:16:00.000Z' } },
    { kind: 'milestone', status: 'authorized', professionalPayout: 200, timestamps: { transferredAt: null } },
    { kind: 'milestone', status: 'pending', professionalPayout: 999 },
  ]
  assert.deepEqual(overviewPayout(records), { amount: 750, lastPayoutAt: '2026-12-02T15:16:00.000Z', milestoneCount: 3 })
})

test('booking overview: a direct booking shows its own current payout', () => {
  assert.deepEqual(
    overviewPayout([{ kind: 'booking', status: 'partially_refunded', professionalPayout: 375, professionalPayoutAfterRefund: 125, transferredAt: '2026-12-03T09:00:00.000Z' }]),
    { amount: 125, lastPayoutAt: '2026-12-03T09:00:00.000Z', milestoneCount: 0 },
  )
  assert.equal(overviewPayout([]), null)
  assert.equal(overviewPayout([{ kind: 'booking', status: 'pending', professionalPayout: 10 }]), null)
})

test('booking overview: an unknown payout is not shown as a partial sum, and a failed transfer is not a payout date', () => {
  const payout = overviewPayout([
    { kind: 'milestone', status: 'completed', professionalPayout: 300, transfer: { status: 'failed' }, timestamps: { transferredAt: '2026-12-01T00:00:00.000Z' } },
    { kind: 'milestone', status: 'completed', professionalPayout: null },
  ])
  assert.equal(payout.amount, null)
  assert.equal(payout.lastPayoutAt, null)
  assert.equal(currentPayout({ status: 'refunded', professionalPayout: 300 }), 0)
})

test('admin payments: the refund column sums the cash refunds incl. VAT and skips failed ones', () => {
  assert.deepEqual(refundSummary({ refunds: [
    { amount: 250, vatAmount: 43.39, status: 'succeeded' },
    { amount: 20, vatAmount: 3.47 },
    { amount: 99, vatAmount: 1, status: 'failed' },
  ] }), { total: 270, vat: 46.86, count: 2 })
  assert.equal(refundSummary({ refunds: [] }), null)
  assert.equal(refundSummary({ refunds: [{ amount: 10 }] }).vat, null)
  // A backend total wins over the row's own list.
  assert.deepEqual(refundSummary({ refundedTotal: 120, refundedVatAmount: 20.83, refunds: [{ amount: 100 }] }), { total: 120, vat: 20.83, count: 1 })
})

test('admin payments: VAT is the customer VAT minus the professional VAT, shown only when both are known', () => {
  assert.deepEqual(vatSummary({ vatAmount: 86.24, extraCostVatAmount: 4 }), { customer: 90.24, professional: null, difference: null })
  assert.deepEqual(vatSummary({ vatAmount: 86.24, professionalVatAmount: 78.75 }), { customer: 86.24, professional: 78.75, difference: 7.49 })
  assert.deepEqual(vatSummary({ customerVatAmount: 10, professionalVatAmount: 8, vatDifference: 2 }), { customer: 10, professional: 8, difference: 2 })
  // Without the backend figure, refunded VAT is taken off the charged VAT, as the backend does.
  assert.equal(vatSummary({ vatAmount: 86.24, refunds: [{ amount: 250, vatAmount: 43.39 }] }).customer, 42.85)
})

test('admin payments: every milestone row of a booking is listed together, in milestone order', () => {
  const rows = [
    { _id: 'm2', booking: { _id: 'b1' }, milestoneIndex: 2 },
    { _id: 'x', booking: { _id: 'b2' } },
    { _id: 'm0', booking: { _id: 'b1' }, milestoneIndex: 0, milestoneTitle: 'Demolition' },
    { _id: 'm1', booking: { _id: 'b1' }, milestoneIndex: 1 },
  ]
  assert.deepEqual(groupMilestoneRows(rows).map((row) => row._id), ['m0', 'm1', 'm2', 'x'])
  assert.equal(milestoneLabel(rows[2]), 'Milestone 1: Demolition')
  assert.equal(milestoneLabel(rows[1]), null)
  const page = readFileSync(new URL('../app/[ctx]/(pages)/admin/payments/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /groupMilestoneRows\(payments\)\.map/)
  assert.match(page, /payment-refund-cell/)
  assert.match(page, /payment-vat-cell/)
  // A ledger-only milestone entry (id `milestone:<booking>:<index>`) offers no payment actions.
  assert.match(page, /payment\.ledgerOnly \? \(/)
})

test('recheck payment: when Stripe could not be fully searched the result is never a success (retryRecommended)', () => {
  const retry = { recorded: [], reopened: [], unresolved: [], currentIntentSettled: false, retryRecommended: true, retryReason: 'stripe_search_unavailable' }
  assert.equal(milestoneRecheckNotice(retry, 0, false), 'retry')
  assert.equal(milestoneRecheckNotice(retry, 1, false), 'retry')
  assert.equal(milestoneRecheckNotice({ ...retry, recorded: [1] }, 0, false), 'retry')
  assert.equal(milestoneRecheckNotice({ ...retry, unresolved: [1] }, 1, false), 'retry')
  // The backend never reopens while search is unavailable; a reopen still wins if it reports one.
  assert.equal(milestoneRecheckNotice({ ...retry, reopened: [1] }, 0, false), 'reopened')
  // The silent check on load stays quiet unless something changed.
  assert.equal(milestoneRecheckNotice(retry, 1, true), null)
  assert.equal(milestoneRecheckNotice({ ...retry, recorded: [0] }, 0, true), 'recorded')
  assert.equal(milestoneRecheckNotice({ ...retry, retryRecommended: false }, 0, false), 'nothing')
})

test('admin payments: a payout partly funded from the platform balance says so (minor units converted)', () => {
  assert.deepEqual(platformTopUp({ currency: 'eur', balanceTopUpAmount: 4258 }), { amount: 42.58, currency: 'EUR' })
  assert.deepEqual(platformTopUp({ currency: 'EUR', transferCurrency: 'jpy', balanceTopUpAmount: 500 }), { amount: 500, currency: 'JPY' })
  assert.equal(platformTopUp({ currency: 'EUR', balanceTopUpAmount: 0 }), null)
  assert.equal(platformTopUp({ currency: 'EUR' }), null)
  const page = readFileSync(new URL('../app/[ctx]/(pages)/admin/payments/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /from platform balance/)
})

test('booking overview: an earlier milestone refunded after a later one counts at its recorded payout after refund', () => {
  // Backend 3e300b4: the earlier row keeps partially_refunded with professionalPayoutAfterRefund (200 - 30.58).
  const payout = overviewPayout([
    { kind: 'milestone', status: 'partially_refunded', professionalPayout: 200, professionalPayoutAfterRefund: 169.42, timestamps: { transferredAt: '2026-12-01T09:00:00.000Z' } },
    { kind: 'milestone', status: 'refunded', professionalPayout: 150, professionalPayoutAfterRefund: 0 },
    { kind: 'milestone', status: 'completed', professionalPayout: 300, timestamps: { transferredAt: '2026-12-05T09:00:00.000Z' } },
  ])
  assert.deepEqual(payout, { amount: 469.42, lastPayoutAt: '2026-12-05T09:00:00.000Z', milestoneCount: 3 })
})
