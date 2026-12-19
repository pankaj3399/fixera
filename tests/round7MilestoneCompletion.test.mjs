import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { hasUnpaidMilestone } from '../lib/booking/milestoneDisplay.ts'

/**
 * Round 7 B (BK-2026-000164): the customer confirms completion once every
 * milestone with an amount is paid, the same rule the backend applies.
 */
test('round 7 B: only a milestone with an amount to pay blocks the completion', () => {
  assert.equal(hasUnpaidMilestone(undefined), false)
  assert.equal(hasUnpaidMilestone([]), false)
  assert.equal(hasUnpaidMilestone([{ status: 'paid', amount: 500 }, { status: 'paid', amount: 500 }, { status: 'paid', amount: 500 }]), false)
  assert.equal(hasUnpaidMilestone([{ status: 'paid', amount: 500 }, { status: 'pending', amount: 0 }]), false)
  assert.equal(hasUnpaidMilestone([{ status: 'paid', amount: 500 }, { status: 'pending', amount: 500 }]), true)
  // An amount the viewer does not see still blocks: the backend decides.
  assert.equal(hasUnpaidMilestone([{ status: 'pending' }]), true)
})

test('round 7 B: the booking page and the timeline use the shared rule', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')
  const board = readFileSync(new URL('../components/dashboard/BookingTimelineBoard.tsx', import.meta.url), 'utf8')
  assert.equal((page.match(/hasUnpaidMilestone\(booking\.milestonePayments\)/g) || []).length, 2)
  assert.doesNotMatch(page, /milestonePayments\.some\(m => m\.status !== 'paid'\)/)
  assert.match(board, /hasUnpaidMilestone\(milestones\)/)
})

test('Round 7: the payment oversight shows why a payout failed and refunds not taken back from the professional', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/admin/payments/page.tsx', import.meta.url), 'utf8')
  // The reason was typed but never rendered.
  assert.match(page, /getTransferStatus\(payment\) === "failed" && payment\.transferFailureReason &&/)
  assert.match(page, /payment\.payoutReversalFailures\?\.map\(/)
  assert.match(page, /Refund not taken back from the professional/)
})
