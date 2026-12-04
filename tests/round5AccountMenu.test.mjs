import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  bookingDashboardHref,
  customerDashboardTab,
} from '../lib/navigation/accountMenu.ts'

// Round 5, Final Touches Part 4 item 5: booking dashboard in the avatar menu,
// and one distinct icon per entry.

test('every role with a booking dashboard gets a Bookings link', () => {
  assert.equal(bookingDashboardHref('professional'), '/dashboard/bookings')
  assert.equal(bookingDashboardHref('customer'), '/dashboard?tab=my_bookings')
  assert.equal(bookingDashboardHref('admin'), null)
  assert.equal(bookingDashboardHref('employee'), null)
  assert.equal(bookingDashboardHref(undefined), null)
})

test('the customer dashboard opens the tab named in ?tab=', () => {
  assert.equal(customerDashboardTab('my_bookings'), 'my_bookings')
  assert.equal(customerDashboardTab('my_quotes'), 'my_quotes')
  assert.equal(customerDashboardTab('nonsense'), 'my_bookings')
  assert.equal(customerDashboardTab(null), 'my_bookings')
})

test('the avatar menu entries use distinct icons', () => {
  const source = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')
  const menu = source.slice(source.indexOf('<DropdownMenuContent'), source.indexOf('</DropdownMenuContent>'))
  const icons = [...menu.matchAll(/<([A-Z][A-Za-z]+) className="mr-2 h-4 w-4"/g)].map((m) => m[1])
  assert.deepEqual(icons, ['LayoutDashboard', 'CalendarCheck', 'UserCog', 'Gift', 'LifeBuoy', 'LogOut'])
  assert.equal(new Set(icons).size, icons.length)
  assert.match(menu, /t\("bookings"\)/)
})

test('the Bookings label exists in en, nl and fr', () => {
  for (const locale of ['en', 'nl', 'fr']) {
    const nav = JSON.parse(readFileSync(new URL(`../messages/${locale}/nav.json`, import.meta.url), 'utf8'))
    assert.equal(typeof nav.bookings, 'string')
    assert.ok(nav.bookings.length > 0)
  }
})

test('the mobile menu entries carry the same icons as the desktop menu', () => {
  const source = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')
  const start = source.indexOf('<Link href="/dashboard"><LayoutDashboard')
  assert.ok(start > 0, 'mobile dashboard button has an icon')
  const mobile = source.slice(start, source.indexOf('{t("logOut")}', start))
  const icons = [...mobile.matchAll(/<([A-Z][A-Za-z]+) className="mr-2 h-4 w-4"/g)].map((m) => m[1])
  assert.deepEqual(icons, ['LayoutDashboard', 'CalendarCheck', 'UserCog', 'Gift', 'LifeBuoy', 'LogOut'])
})
