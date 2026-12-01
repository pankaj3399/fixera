import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

const { isBookingAttendedBy } = await import('../lib/calendar/bookingEvents.ts')

const PRO = '6a0000000000000000000001'
const EMP1 = '6a0000000000000000000002'
const EMP2 = '6a0000000000000000000003'

test('24B: an hour-mode booking the two employees attend is not on the professional\'s calendar', () => {
  const booking = { assignedTeamMembers: [EMP1, EMP2], resourcePlan: [] }
  assert.equal(isBookingAttendedBy(booking, PRO), false)
  assert.equal(isBookingAttendedBy(booking, EMP1), true)
  assert.equal(isBookingAttendedBy(booking, EMP2), true)
})

test('24B: min 1 - only the one attending resource sees the booking', () => {
  const booking = { assignedTeamMembers: [{ _id: EMP1 }] }
  assert.equal(isBookingAttendedBy(booking, EMP1), true)
  assert.equal(isBookingAttendedBy(booking, EMP2), false)
  assert.equal(isBookingAttendedBy(booking, PRO), false)
  assert.equal(isBookingAttendedBy({ assignedTeamMembers: [PRO] }, PRO), true)
})

test('a resource plan decides attendance day by day; legacy rows stay with the professional', () => {
  const planned = {
    assignedTeamMembers: [PRO, EMP1],
    resourcePlan: [
      { resourceId: PRO, days: ['2026-10-28T00:00:00.000Z'] },
      { resourceId: { _id: EMP1 }, days: [] },
    ],
  }
  assert.equal(isBookingAttendedBy(planned, PRO), true)
  assert.equal(isBookingAttendedBy(planned, EMP1), false)
  // No recorded attendee at all (legacy booking): shown to the professional.
  assert.equal(isBookingAttendedBy({ assignedTeamMembers: [] }, PRO), true)
  assert.equal(isBookingAttendedBy({}, PRO), true)
  assert.equal(isBookingAttendedBy(null, PRO), false)
})

test('the personal calendar filters on attendance and loads every bookings page', () => {
  const profile = readFileSync(new URL('../app/[ctx]/(pages)/profile/page.tsx', import.meta.url), 'utf8')
  assert.match(profile, /isBookingAttendedBy\(booking, currentUserId\) &&/)
  assert.match(profile, /\/api\/bookings\/my-bookings\?limit=\$\{PAGE_SIZE\}&page=\$\{page\}/)
  // Paging (every page, stop on the last/short page) lives in loadAllBookingPages (tests/cr4ReviewFixes).
  assert.match(profile, /await loadAllBookingPages<unknown>\(/)
})
