// CodeRabbit follow-ups on PR #294 (round 3b): timeline day-mode end and
// buffer boundary, service-address radius check, checkout points retry.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { transformSync } from '@swc/core'
import { format } from 'date-fns'
import { enGB } from 'date-fns/locale'
import { formatInTimeZone } from 'date-fns-tz'
import { getTimelineDisplaySchedule, getTimelineBounds, resolveTimelineShowTimes, toTimelineDate } from '../lib/bookingTimeline.ts'
import { resolveServiceCoordinates } from '../lib/serviceAddress.ts'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const board = read('components/dashboard/BookingTimelineBoard.tsx')
const formatter = board.slice(board.indexOf('const formatDateLabel ='), board.indexOf('const hasPayableMilestone ='))
const builder = board.slice(board.indexOf('const buildTooltip ='), board.indexOf('const renderActionButtons ='))
const code = transformSync(`${formatter}\n${builder}`, { jsc: { parser: { syntax: 'typescript' } } }).code
const buildTooltip = new Function('format', 'formatInTimeZone', 'toTimelineDate', 'getDisplaySchedule', 'resolveTimelineShowTimes', 'getBookingPrice', 'formatMoney', 't', 'dateFns', `${code}; return buildTooltip;`)(
  format, formatInTimeZone, toTimelineDate, getTimelineDisplaySchedule, resolveTimelineShowTimes, () => null, () => '', (key, values) => values?.value ?? key, enGB,
)
const localKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const withTZ = (tz, fn) => {
  const previous = process.env.TZ
  process.env.TZ = tz
  try { return fn() } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous }
}
const days = { scheduleSnapshot: { executionDuration: { value: 5, unit: 'days' } } }

test('day-mode tooltip end keeps the calendar day of a date-only execution end', () => withTZ('UTC', () => {
  const booking = { ...days, status: 'booked', scheduleTimeZone: 'America/New_York', scheduledStartDate: '2026-11-20', scheduledExecutionEndDate: '2026-11-24' }
  assert.equal(buildTooltip(booking, getTimelineBounds(booking)), '20 Nov 2026\n24 Nov 2026')
}))

test('day-mode tooltip end follows a clipped bar without a zone shift', () => withTZ('UTC', () => {
  const booking = {
    ...days, status: 'booked', scheduleTimeZone: 'America/New_York',
    scheduledStartDate: '2026-11-06', scheduledExecutionEndDate: '2026-11-26',
    scheduledBufferStartDate: '2026-11-25', scheduledBufferEndDate: '2026-11-26',
    resourcePlan: [{ days: ['2026-11-06T00:00:00.000Z', '2026-11-24T00:00:00.000Z'] }],
  }
  const bounds = getTimelineBounds(booking)
  assert.equal(localKey(bounds.end), '2026-11-24')
  assert.equal(buildTooltip(booking, bounds).split('\n')[1], '24 Nov 2026')
}))

test('hour-mode tooltip end keeps the recorded instant in the recorded zone', () => withTZ('America/Los_Angeles', () => {
  const booking = { status: 'booked', scheduleTimeZone: 'Europe/Brussels', scheduleSnapshot: { executionDuration: { unit: 'hours' } },
    scheduledStartDate: '2026-11-04T23:30:00Z', scheduledExecutionEndDate: '2026-11-05T23:30:00Z', scheduledStartTime: '00:30', scheduledEndTime: '00:30' }
  assert.equal(buildTooltip(booking, getTimelineBounds(booking)), '05 Nov 2026 00:30\n06 Nov 2026 00:30')
}))

test('day mode: an execution end at a midnight buffer start ends the bar the day before', () => {
  const booking = {
    ...days, status: 'booked', scheduledStartDate: '2026-11-20',
    scheduledExecutionEndDate: '2026-11-25', scheduledBufferStartDate: '2026-11-25', scheduledBufferEndDate: '2026-11-26',
  }
  assert.equal(localKey(getTimelineBounds(booking).end), '2026-11-24')
  // A buffer start later on that day clips the bar the same way as before.
  const later = { ...booking, scheduledExecutionEndDate: '2026-11-25T12:00:00', scheduledBufferStartDate: '2026-11-25T09:00:00' }
  assert.equal(localKey(getTimelineBounds(later).end), '2026-11-25')
  // Hour mode keeps the strict comparison: an end at the buffer start stands.
  const hour = { scheduleSnapshot: { executionDuration: { unit: 'hours' } }, scheduledStartDate: '2026-10-26T13:00:00Z', scheduledExecutionEndDate: '2026-10-26T15:00:00Z', scheduledBufferStartDate: '2026-10-26T15:00:00Z', scheduledBufferEndDate: '2026-10-26T16:00:00Z' }
  assert.equal(getTimelineBounds(hour).end.toISOString(), '2026-10-26T15:00:00.000Z')
})

test('the radius check uses the selected service address, never a placeholder', () => {
  const brussels = [4.35, 50.85]
  const manualPlace = { formatted_address: 'Rue X 1, 4000 Liège', coordinates: { lat: 50.63, lng: 5.57 } }
  // Profile is [0, 0]: a manual address with coordinates is used.
  assert.deepEqual(resolveServiceCoordinates({ place: manualPlace, useProfileAddress: false, profileCoordinates: [0, 0] }), [5.57, 50.63])
  // A manual address always wins over the profile point.
  assert.deepEqual(resolveServiceCoordinates({ place: manualPlace, useProfileAddress: false, profileCoordinates: brussels }), [5.57, 50.63])
  // A manual address without coordinates never borrows the profile point.
  assert.equal(resolveServiceCoordinates({ place: undefined, useProfileAddress: false, profileCoordinates: brussels }), undefined)
  // Profile address in use: the profile point, but never the placeholder.
  assert.deepEqual(resolveServiceCoordinates({ place: undefined, useProfileAddress: true, profileCoordinates: brussels }), brussels)
  assert.equal(resolveServiceCoordinates({ place: undefined, useProfileAddress: true, profileCoordinates: [0, 0] }), undefined)
  assert.equal(resolveServiceCoordinates({ place: { coordinates: { lat: 0, lng: 0 } }, useProfileAddress: true, profileCoordinates: [0, 0] }), undefined)
  assert.equal(resolveServiceCoordinates({ place: undefined, useProfileAddress: true, profileCoordinates: [200, 10] }), undefined)

  const form = read('components/project/ProjectBookingForm.tsx')
  assert.match(form, /resolveServiceCoordinates\(\{\s*place: servicePlace,\s*useProfileAddress,\s*profileCoordinates: user\?\.location\?\.coordinates,\s*\}\)/)
  assert.match(form, /const customerLat = customerServiceCoordinates\?\.\[1\] \?\? null/)
  assert.match(form, /coordinates: customerServiceCoordinates,/)
})

test('checkout points: a failed balance reload offers a retry instead of hiding the points box', () => {
  const page = read('app/[ctx]/bookings/[id]/payment/page.tsx')
  assert.match(page, /setPointsBalanceFailed\(true\)/)
  assert.match(page, /setPointsBalanceFailed\(false\)/)
  assert.match(page, /&& \(pointsBalanceFailed \|\| \(discountInfo\?\.pointsRedeemed \?\? 0\) > 0 \|\| pointsBalance\.points >= pointsBalance\.minRedemptionPoints\)/)
  assert.match(page, /data-testid="checkout-points-balance-failed"/)
  assert.match(page, /onClick=\{\(\) => setPointsReloadKey\(\(key\) => key \+ 1\)\}/)
  for (const locale of ['en', 'nl', 'fr']) {
    const points = JSON.parse(read(`messages/${locale}/checkout.json`)).paymentPage.points
    assert.ok(points.balanceUnavailable && points.retryBalance, `${locale} points retry strings`)
  }
})
