import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)
const { intakeStatusOf, intakeViewState, intakeBlocksQuotation, intakeRequestTimePassed, pendingIntakeReschedule } = await import('../lib/booking/renovationIntake.ts')

const NOW = new Date('2027-01-04T07:00:00.000Z')
const intake = (extra = {}) => ({
  startDate: '2027-01-05T07:00:00.000Z',
  endDate: '2027-01-05T09:00:00.000Z',
  timeZone: 'Europe/Brussels',
  ...extra,
})

test('Renovation intake (1c): states the booking page shows', () => {
  assert.equal(intakeStatusOf(null), null)
  // Intakes planned before statuses existed read as a request.
  assert.equal(intakeStatusOf(intake()), 'requested')
  assert.equal(intakeViewState({ status: 'rfq', intakeSchedule: intake() }, NOW), 'requested')
  assert.equal(intakeViewState({ status: 'rfq', intakeSchedule: intake({ status: 'accepted' }) }, NOW), 'upcoming')
  assert.equal(intakeViewState({ status: 'rfq', intakeSchedule: intake({ status: 'accepted' }) }, new Date('2027-01-05T07:00:00.000Z')), 'started')
  assert.equal(intakeViewState({ status: 'rfq_accepted', intakeSchedule: intake({ status: 'cancelled', cancellationKind: 'declined' }) }, NOW), 'cancelled')
  assert.equal(intakeViewState({ status: 'cancelled', intakeSchedule: intake({ status: 'accepted' }) }, NOW), 'cancelled')
  assert.equal(intakeViewState({ status: 'rfq' }, NOW), null)
})

test('Renovation intake (1c): the quotation request opens only after the intake started or was cancelled', () => {
  assert.equal(intakeBlocksQuotation({ status: 'rfq', intakeSchedule: intake({ status: 'requested' }) }, NOW), true)
  assert.equal(intakeBlocksQuotation({ status: 'rfq', intakeSchedule: intake({ status: 'accepted' }) }, NOW), true)
  assert.equal(intakeBlocksQuotation({ status: 'rfq', intakeSchedule: intake({ status: 'accepted' }) }, new Date('2027-01-05T08:00:00.000Z')), false)
  assert.equal(intakeBlocksQuotation({ status: 'rfq', intakeSchedule: intake({ status: 'cancelled' }) }, NOW), false)
  assert.equal(intakeBlocksQuotation({ status: 'rfq' }, NOW), false, 'non-renovation RFQs are unchanged')
  assert.equal(pendingIntakeReschedule(intake({ rescheduleRequest: { status: 'pending', requestedByRole: 'customer' } }))?.requestedByRole, 'customer')
  assert.equal(pendingIntakeReschedule(intake({ rescheduleRequest: { status: 'declined' } })), null)
})

test('Renovation RFQ wizard (1b): renovation packages pick an intake slot and send it', () => {
  const source = readFileSync(new URL('../components/project/ProjectBookingForm.tsx', import.meta.url), 'utf8')
  assert.match(source, /<IntakeSlotPicker/)
  assert.match(source, /\/api\/public\/projects\/\$\{project\._id\}\/intake-slots/)
  assert.match(source, /toasts\.selectIntakeSlot/)
  assert.match(source, /intakeSlot:\s*\n?\s*isRenovationRfq && intakeSlot/)
  assert.match(source, /INTAKE_SLOT_TAKEN/)
})

test('Renovation booking page (1c): the intake card replaces the RFQ answer until the intake started', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/bookings/[id]/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /<RenovationIntakeCard/)
  assert.match(page, /booking\.status === "rfq" && !intakeBlocksQuotation\(booking\)/)
  const card = readFileSync(new URL('../components/booking/RenovationIntakeCard.tsx', import.meta.url), 'utf8')
  for (const path of ["'/respond'", "'/cancel'", "'/reschedule'", "'/reschedule/respond'"]) assert.ok(card.includes(path), path)
})

test('Renovation intake copy exists in en, nl and fr', () => {
  const keys = (object, prefix = '') => Object.entries(object).flatMap(([key, value]) =>
    value && typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`])
  for (const namespace of ['bookings', 'projectBooking']) {
    const read = (locale) => JSON.parse(readFileSync(new URL(`../messages/${locale}/${namespace}.json`, import.meta.url), 'utf8'))
    const en = keys(read('en').intake).sort()
    assert.ok(en.length > 5, namespace)
    for (const locale of ['nl', 'fr']) assert.deepEqual(keys(read(locale).intake).sort(), en, `${namespace} ${locale}`)
  }
})

test('Renovation intake (1c): a request left unanswered past its time can no longer be accepted', () => {
  const requested = { status: 'rfq', intakeSchedule: intake() }
  assert.equal(intakeRequestTimePassed(requested, NOW), false)
  assert.equal(intakeRequestTimePassed(requested, new Date('2027-01-05T07:00:00.000Z')), true)
  // Only an unanswered request: an accepted intake that started opens the quotation request instead.
  assert.equal(intakeRequestTimePassed({ status: 'rfq', intakeSchedule: intake({ status: 'accepted' }) }, new Date('2027-01-06T07:00:00.000Z')), false)
  assert.equal(intakeRequestTimePassed({ status: 'rfq' }, NOW), false)
  const card = readFileSync(new URL('../components/booking/RenovationIntakeCard.tsx', import.meta.url), 'utf8')
  assert.match(card, /!requestTimePassed && \(/)
})
