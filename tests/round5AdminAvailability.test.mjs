import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  buildTimeZoneOptions,
  initialAdminTimeZone,
  timeZoneOffsetLabel,
} from '../lib/admin/timeZoneOptions.ts'
import { register } from 'node:module'

// scheduleUtils imports './logger' without an extension: resolve it through
// the swc loader hooks, like freshReviewFixes does.
register('./swc-loader.mjs', import.meta.url)
const { getScheduleWindow, getVisibleScheduleDays } = await import('../lib/scheduleUtils.ts')

// Round 5, Final Touches Part 4 item 9a/9b: admin availability time zone and
// the weekly calendar window.

test('no saved zone starts on the browser zone, never on UTC', () => {
  assert.equal(initialAdminTimeZone(null, 'Europe/Brussels'), 'Europe/Brussels')
  assert.equal(initialAdminTimeZone(undefined, 'Europe/Brussels'), 'Europe/Brussels')
  assert.equal(initialAdminTimeZone('America/New_York', 'Europe/Brussels'), 'America/New_York')
  assert.equal(initialAdminTimeZone('UTC+1', 'Europe/Brussels'), 'Europe/Brussels')
})

test('the select lists IANA zones with their UTC offset and always the browser and saved zone', () => {
  const options = buildTimeZoneOptions(['Europe/Brussels', 'America/New_York'], new Date('2026-12-04T12:00:00Z'))
  const brussels = options.find((option) => option.value === 'Europe/Brussels')
  assert.equal(brussels.label, 'Europe/Brussels (UTC+01:00)')
  assert.ok(options.some((option) => option.value === 'America/New_York'))
  assert.ok(options.some((option) => option.value === 'UTC'))
  assert.equal(timeZoneOffsetLabel('Europe/Brussels', new Date('2026-07-01T12:00:00Z')), '+02:00')
  assert.equal(timeZoneOffsetLabel('UTC'), '+00:00')
})

test('the admin calendar shows only configured working days and hours', () => {
  const weekdays = {
    monday: { available: true, startTime: '09:00', endTime: '17:00' },
    tuesday: { available: true, startTime: '08:30', endTime: '16:00' },
    wednesday: { available: true, startTime: '09:00', endTime: '17:00' },
    thursday: { available: true, startTime: '09:00', endTime: '17:00' },
    friday: { available: true, startTime: '09:00', endTime: '18:00' },
    saturday: { available: false },
    sunday: { available: false },
  }
  assert.deepEqual(getScheduleWindow(weekdays), { dayStart: '08:30', dayEnd: '18:00' })
  assert.deepEqual(getVisibleScheduleDays(weekdays), [1, 2, 3, 4, 5])

  const source = readFileSync(new URL('../components/AdminAvailability.tsx', import.meta.url), 'utf8')
  assert.match(source, /dayStart=\{calendarWindow\.dayStart\}/)
  assert.match(source, /visibleDays=\{calendarDays\}/)
  assert.match(source, /getScheduleWindow\(availability\)/)
  assert.match(source, /<select id="admin-time-zone"/)
  assert.match(source, /initialAdminTimeZone\(json\.data\?\.timeZone, viewerTimeZone\)/)
})

test('the weekly calendar keeps the displayed week when the time zone changes', () => {
  const source = readFileSync(new URL('../components/calendar/WeeklyAvailabilityCalendar.tsx', import.meta.url), 'utf8')
  assert.match(source, /const weekZoneRef = useRef\(calendarTimeZone\)/)
  assert.match(source, /formatInTimeZone\(prev, previousZone, 'yyyy-MM-dd'\)/)
  assert.match(source, /fromZonedTime\(`\$\{mondayDate\}T00:00:00`, calendarTimeZone\)/)
})

test('CodeRabbit round 5: an admin without a saved schedule keeps the 24/7 calendar; editing a day opts into the schedule', () => {
  const source = readFileSync(new URL('../components/AdminAvailability.tsx', import.meta.url), 'utf8')
  // Derived from the loaded response before the 09:00-17:00 form defaults are merged in.
  assert.match(source, /const isTwentyFourSeven = !scheduleConfigured/)
  assert.doesNotMatch(source, /const isTwentyFourSeven = !hasStoredScheduleTimes\(availability\)/)
  const load = source.indexOf('const loadedAvailability = json.data?.availability')
  const merge = source.indexOf('setAvailability(mergeLoadedAvailability(loadedAvailability))')
  assert.ok(load > 0 && merge > load)
  assert.match(source.slice(load, merge), /hasStoredScheduleTimes\(loadedAvailability/)
  // Every day control edits through editAvailability (which opts in).
  assert.equal((source.match(/=> setAvailability\(\(current\)/g) || []).length, 0)
  assert.equal((source.match(/editAvailability\(\(current\)/g) || []).length, 3)
})
