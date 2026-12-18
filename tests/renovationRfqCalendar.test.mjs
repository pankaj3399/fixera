import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)
const { renovationCalendarEntries } = await import('../lib/calendar/renovationEvents.ts')
const { collectStepErrors } = await import('../lib/projectWizardValidation.ts')

const INTAKE = '6a0000000000000000000011'
const PLANNER = '6a0000000000000000000012'
const OTHER = '6a0000000000000000000013'

const booking = (status) => ({
  _id: 'b1',
  status,
  intakeSchedule: {
    startDate: '2027-01-04T08:00:00.000Z',
    endDate: '2027-01-04T10:00:00.000Z',
    bufferEndDate: '2027-01-04T11:00:00.000Z',
    resources: [INTAKE],
  },
  preparationSchedule: {
    startDate: '2027-01-11T09:00:00.000Z',
    endDate: '2027-01-13T23:00:00.000Z',
    resources: [{ _id: PLANNER }],
  },
})

test('Renovation RFQ: the intake team sees the intake and its buffer from the RFQ on', () => {
  for (const status of ['rfq', 'rfq_accepted', 'quoted', 'booked']) {
    const entries = renovationCalendarEntries(booking(status), INTAKE)
    assert.deepEqual(entries.map((entry) => entry.kind), ['intake', 'intake-buffer'], status)
    assert.equal(entries[0].end.toISOString(), '2027-01-04T10:00:00.000Z')
    assert.equal(entries[1].end.toISOString(), '2027-01-04T11:00:00.000Z')
  }
  assert.deepEqual(renovationCalendarEntries(booking('rfq'), OTHER), [])
  assert.deepEqual(renovationCalendarEntries(booking('cancelled'), INTAKE), [], 'a rejected RFQ releases the intake')
  const cancelledIntake = booking('rfq_accepted')
  cancelledIntake.intakeSchedule.status = 'cancelled'
  assert.deepEqual(renovationCalendarEntries(cancelledIntake, INTAKE), [], 'a declined or cancelled intake frees the team')
})

test('Renovation RFQ: the planning team sees the quoted preparation only once the quotation is accepted and paid', () => {
  for (const status of ['rfq', 'quoted', 'quote_accepted', 'payment_pending', 'cancelled']) {
    assert.deepEqual(renovationCalendarEntries(booking(status), PLANNER), [], status)
  }
  for (const status of ['booked', 'in_progress', 'professional_completed', 'completed']) {
    assert.deepEqual(renovationCalendarEntries(booking(status), PLANNER).map((entry) => entry.kind), ['preparation'], status)
  }
  assert.deepEqual(renovationCalendarEntries(booking('booked'), OTHER), [])
})

test('Renovation RFQ: preparation is drawn as non-blocking time on the calendar', () => {
  const source = readFileSync(new URL('../components/calendar/WeeklyAvailabilityCalendar.tsx', import.meta.url), 'utf8')
  assert.match(source, /'intake' \| 'preparation'/)
  assert.match(source, /segment\.type === 'preparation' && 'border border-dashed/)
})

test('Renovation RFQ wizard: the planning and execution teams are offered in both planning modes', () => {
  const source = readFileSync(new URL('../components/professional/project-wizard/Step1BasicInfo.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /\{\(formData\.renovationPlanning\?\.fixeraManaged\) && \(/)
  assert.match(source, /step1\.planning\.offlineHint/)
})

test('Renovation RFQ wizard: every renovation package needs an intake duration', () => {
  const t = (key, values) => `${key}${values?.package ? `:${values.package}` : ''}`
  const sub = { name: 'Kitchen', pricing: { type: 'rfq', priceRange: { min: 1000, max: 5000 } }, executionDuration: { range: { min: 1, max: 5 } } }
  const renovation = collectStepErrors(2, { category: 'Renovation', subprojects: [sub] }, t)
  assert.ok(renovation.includes('validation.intakeDurationRenovation:Kitchen'), renovation.join(', '))
  const withIntake = collectStepErrors(2, { category: 'Renovation', subprojects: [{ ...sub, intakeDuration: { value: 2 } }] }, t)
  assert.ok(!withIntake.some((error) => error.startsWith('validation.intakeDurationRenovation')))
  const other = collectStepErrors(2, { category: 'Plumbing', subprojects: [sub] }, t)
  assert.ok(!other.some((error) => error.startsWith('validation.intakeDurationRenovation')))
})

test('Renovation RFQ booking detail: the customer and the professional see when the intake is', async () => {
  const { formatIntakeWindow } = await import('../lib/calendar/renovationEvents.ts')
  const intake = { startDate: '2027-01-05T07:00:00.000Z', endDate: '2027-01-05T09:00:00.000Z', timeZone: 'Europe/Brussels' }
  assert.equal(formatIntakeWindow(intake, 'en-GB'), '5 Jan 2027, 08:00 - 10:00 (Europe/Brussels)')
  assert.equal(formatIntakeWindow({ ...intake, timeZone: 'Not/AZone' }, 'en-GB'), '5 Jan 2027, 08:00 - 10:00 (Europe/Brussels)')
  assert.equal(formatIntakeWindow(null, 'en-GB'), null)
  const overview = readFileSync(new URL('../components/booking/details/OverviewPanel.tsx', import.meta.url), 'utf8')
  assert.match(overview, /dt\("fields\.intakeMeeting", "Intake meeting"\)/)
  assert.match(overview, /formatIntakeWindow\(booking\.intakeSchedule, intl\)/)
  for (const locale of ['en', 'nl', 'fr']) {
    const messages = JSON.parse(readFileSync(new URL(`../messages/${locale}/bookings.json`, import.meta.url), 'utf8'))
    assert.ok(messages.details.fields.intakeMeeting, locale)
  }
})
