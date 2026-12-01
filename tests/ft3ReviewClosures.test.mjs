import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hooks, loadComponent, findAll, common, settle, textOf } from './reviewComponentHarness.mjs'

const companyClosures = await import('../lib/calendar/companyClosures.ts')

test('every employee calendar includes company closure days and ranges after list refresh', async () => {
  const previousTZ = process.env.TZ
  process.env.TZ = 'America/New_York'
  const previousFetch = globalThis.fetch
  const state = hooks()
  const Calendar = () => null
  const employees = ['one', 'two'].map(_id => ({ _id, name: _id, isActive: true, hasEmail: true, invitedAt: '2026-01-01' }))
  let closures = { companyBlockedDates: [{ date: '2027-01-04', reason: 'Closed' }], companyBlockedRanges: [{ startDate: '2027-01-06T09:00:00Z', endDate: '2027-01-07T17:00:00Z', reason: 'Holiday', isHoliday: true }] }
  globalThis.fetch = async () => ({ json: async () => ({ success: true, data: { employees, ...closures } }) })
  try {
    const Team = loadComponent('../components/TeamManagement.tsx', {
      ...common, react: state.api,
      '@/components/calendar/WeeklyAvailabilityCalendar': { default: Calendar, __esModule: true },
      '@/lib/dateUtils': { toLocalInputValue: v => v, getDateValue: v => v, toIsoDateTime: v => v },
      '@/lib/scheduleUtils': { getScheduleWindow: () => ({}), getVisibleScheduleDays: () => [] },
      '@/lib/calendar/bookingEvents': { bookingCalendarEventType: () => 'booking' },
      '@/lib/calendar/companyClosures': companyClosures,
      '@/lib/i18n/useFormatLocale': { useFormatLocale: () => ({ intl: 'en' }) },
    })
    const render = () => { const tree = state.render(() => Team()); state.flush(); return tree }
    render(); await settle()
    for (let i = 0; i < 2; i++) {
      let tree = render()
      const buttons = findAll(tree, node => node.props?.title === 'teamManagement.actions.manageAvailability')
      assert.equal(buttons.length, 2)
      buttons[i].props.onClick()
      const events = findAll(render(), node => node.type === Calendar)[0].props.events
      assert.equal(events.length, 2)
      assert.ok(events.every(event => event.type === 'company' && event.readOnly))
      assert.equal(events[0].title, 'eventTitles.holiday')
      assert.equal(events[1].title, 'eventTitles.companyClosure')
      assert.equal(events[1].start.getDate(), 4)
      assert.ok(events[1].end > events[1].start)
    }
    // Save reloads the employee-list response while booking/personal ranges
    // are unchanged: closure state must be a calendar memo dependency.
    closures = { companyBlockedDates: [{ date: '2027-02-01T00:00:00.000Z', reason: 'Updated closure' }], companyBlockedRanges: [] }
    const save = findAll(render(), node => node.props?.onClick && textOf(node) === 'teamManagement.availabilityDialog.saveAvailability')[0]
    assert.ok(save)
    await save.props.onClick(); await settle()
    const updated = findAll(render(), node => node.type === Calendar)[0].props.events
    assert.equal(updated.length, 1)
    assert.equal(updated[0].meta.note, 'Updated closure')
    assert.equal(updated[0].start.getMonth(), 1)
    assert.equal(updated[0].start.getDate(), 1, 'ISO midnight remains February 1 in New York')
    assert.equal(updated[0].start.getHours(), 0)
    assert.equal(updated[0].end.getDate(), 1)
    assert.equal(updated[0].end.getHours(), 23)
  } finally { state.unmount(); globalThis.fetch = previousFetch; if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ }
})

test('FT3.2 #21: the employee\'s own calendar shows company closures, including whole-day ISO-midnight ones', async () => {
  const previousTZ = process.env.TZ
  process.env.TZ = 'Europe/Brussels'
  const previousFetch = globalThis.fetch
  const state = hooks()
  const Calendar = () => null
  const effective = {
    availability: {},
    blockedDates: [],
    blockedRanges: [],
    bookingBlockedRanges: [],
    // A legacy whole-day closure date, a one-day range stored midnight to
    // midnight (dropped before as an empty range) and a real instant range.
    companyBlockedDates: [{ date: '2026-12-24T00:00:00.000Z', reason: 'Christmas Eve' }],
    companyBlockedRanges: [
      { startDate: '2026-12-25T00:00:00.000Z', endDate: '2026-12-25T00:00:00.000Z', reason: 'Christmas', isHoliday: true },
      { startDate: '2026-12-27T23:00:00.000Z', endDate: '2026-12-31T16:00:00.000Z', reason: 'Year-end closure' },
    ],
  }
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: true, data: effective }) })
  try {
    const Employee = loadComponent('../components/EmployeeAvailability.tsx', {
      ...common, react: state.api,
      '@/contexts/AuthContext': { useAuth: () => ({ user: { _id: 'emp', role: 'employee' } }) },
      '@/components/calendar/WeeklyAvailabilityCalendar': { default: Calendar, __esModule: true },
      '@/lib/dateUtils': { toLocalInputValue: v => v, getDateValue: v => v, toIsoDateTime: v => v },
      '@/lib/scheduleUtils': { getScheduleWindow: () => ({}), getVisibleScheduleDays: () => [] },
      '@/lib/calendar/bookingEvents': { bookingCalendarEventType: () => 'booking' },
      '@/lib/calendar/companyClosures': companyClosures,
      '@/lib/i18n/useFormatLocale': { useFormatLocale: () => ({ intl: 'en' }) },
    })
    const render = () => { const tree = state.render(() => Employee({})); state.flush(); return tree }
    render(); await settle()
    const calendars = findAll(render(), node => node.type === Calendar)
    assert.equal(calendars.length, 1)
    const company = calendars[0].props.events.filter(event => event.type === 'company')
    assert.equal(company.length, 3)
    assert.ok(company.every(event => event.readOnly && event.end > event.start))
    const christmas = company.find(event => event.meta.note === 'Christmas')
    assert.equal(christmas.title, 'eventTitles.holiday')
    assert.equal(christmas.start.getDate(), 25)
    assert.equal(christmas.start.getHours(), 0)
    assert.equal(christmas.end.getDate(), 25)
    assert.equal(christmas.end.getHours(), 23)
    const eve = company.find(event => event.meta.note === 'Christmas Eve')
    assert.equal(eve.title, 'eventTitles.companyClosure')
    assert.equal(eve.start.getDate(), 24)
    const yearEnd = company.find(event => event.meta.note === 'Year-end closure')
    assert.equal(yearEnd.start.toISOString(), '2026-12-27T23:00:00.000Z')
  } finally { state.unmount(); globalThis.fetch = previousFetch; if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ }
})
