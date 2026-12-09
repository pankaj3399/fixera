import assert from 'node:assert/strict'
import { test } from 'node:test'
import { milestoneRecheckNotice } from '../lib/booking/milestoneVerification.ts'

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
