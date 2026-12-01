import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'
import { createTranslator } from 'next-intl'
register('./swc-loader.mjs', import.meta.url)

// CodeRabbit round 4 (fixera#294) review threads.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

// ── profile/page.tsx:643 / :653: personal calendar bookings paging ─────────
const { loadAllBookingPages, IncompleteBookingPagesError } = await import('@/lib/calendar/allBookingPages')
const pages = (total, perPage, failOn = new Set()) => async (page) => {
  if (failOn.has(page)) return { ok: false, rows: [] }
  const rows = page <= total ? Array.from({ length: perPage }, (_, i) => `p${page}-${i}`) : []
  return { ok: true, rows, totalPages: total }
}

test('calendar paging follows the reported page count past the old 20-page stop', async () => {
  const rows = await loadAllBookingPages(pages(23, 100), { pageSize: 100 })
  assert.equal(rows.length, 2300)
  assert.ok(rows.includes('p21-0'), 'a booking on page 21 reaches the calendar')
  // Completed pagination still stops (short page / last page).
  assert.equal((await loadAllBookingPages(pages(1, 7), { pageSize: 100 })).length, 7)
})

test('a later-page failure is reported (throws) instead of returning page 1 only; page 1 failure loads nothing', async () => {
  await assert.rejects(loadAllBookingPages(pages(3, 100, new Set([2])), { pageSize: 100 }), IncompleteBookingPagesError)
  assert.equal(await loadAllBookingPages(pages(3, 100, new Set([1])), { pageSize: 100 }), null)
  // A server that never stops reporting pages hits the safety limit loudly.
  await assert.rejects(loadAllBookingPages(pages(10_000, 100), { pageSize: 100, safetyLimit: 5 }), IncompleteBookingPagesError)
})

test('the profile page loads the calendar through that helper and keeps events on a failure', () => {
  const page = read('app/[ctx]/(pages)/profile/page.tsx')
  const effect = page.slice(page.indexOf('const fetchBookingEvents = async'), page.indexOf('fetchBookingEvents()'))
  assert.match(effect, /await loadAllBookingPages<unknown>\(/)
  assert.doesNotMatch(effect, /MAX_PAGES|break\n/)
  // The thrown error reaches the existing toast; setBookingEvents is not reached.
  assert.match(effect, /toast\.error\(t\('toasts\.bookingEventsFailed'\)\)/)
  assert.ok(effect.indexOf('setBookingEvents(events)') > effect.indexOf('loadAllBookingPages'))
})

// ── search/page.tsx:349: Load more pages the SHOWN query only ──────────────
const { loadMoreSearchParams } = await import('@/lib/search/searchPaging')

test('Load more uses the shown results’ query, not filters changed since', () => {
  const shown = 'type=projects&page=1&limit=20&q=paint&sortBy=price_low'
  const next = loadMoreSearchParams(shown, 2)
  assert.equal(next.get('page'), '2')
  assert.equal(next.get('q'), 'paint')
  assert.equal(next.get('sortBy'), 'price_low')
  assert.equal(loadMoreSearchParams(null, 2), null, 'no Load more before a page 1 loaded')
  const page = read('app/[ctx]/(pages)/search/page.tsx')
  const loadMore = page.slice(page.indexOf('const handleLoadMore'), page.indexOf('function appendFilterParams'))
  assert.match(loadMore, /loadMoreSearchParams\(shownSearchQueryRef\.current, nextPage\)/)
  assert.doesNotMatch(loadMore, /buildSearchParams\(/, 'never the current filters')
  // Set from the page-1 response that is put on screen, cleared with the results.
  assert.match(page, /setResults\(\(data\.results \?\? \[\]\) as SearchResult\[\]\);\n\s*shownSearchQueryRef\.current = params\.toString\(\);/)
  assert.equal((page.match(/shownSearchQueryRef\.current = null;/g) || []).length, 2)
})

// ── payment/page.tsx:1930: wallet Retry after a failed FIRST read ──────────
const { showCheckoutWalletPanel, redeemableWalletBalance } = await import('@/lib/booking/checkoutWalletPanel')

test('a failed first wallet read still shows the panel with Retry; redemption needs a loaded enabled balance', () => {
  assert.equal(showCheckoutWalletPanel(true, null, 0), true, 'first read failed: Retry is reachable')
  assert.equal(redeemableWalletBalance(true, null), null)
  const balance = { points: 50, isEnabled: true, minRedemptionPoints: 10, conversionRate: 1 }
  assert.equal(redeemableWalletBalance(true, balance), null, 'a stale balance is not redeemable after a failed reload')
  assert.equal(showCheckoutWalletPanel(false, balance, 0), true)
  assert.equal(showCheckoutWalletPanel(false, { ...balance, points: 5 }, 0), false)
  assert.equal(showCheckoutWalletPanel(false, { ...balance, points: 5 }, 5), true, 'applied points stay removable')
  assert.equal(showCheckoutWalletPanel(false, { ...balance, isEnabled: false }, 0), false)
  assert.equal(showCheckoutWalletPanel(false, null, 0), false)
  const page = read('app/[ctx]/bookings/[id]/payment/page.tsx')
  const panel = page.slice(page.indexOf('showCheckoutWalletPanel(pointsBalanceFailed'), page.indexOf("{pointsError && <p"))
  assert.doesNotMatch(panel, /pointsBalance\./, 'the panel never dereferences an unloaded balance')
  assert.match(panel, /\{!walletBalance \? \(/)
})

// ── Navbar.tsx:186: the account-menu trigger has a name ────────────────────
test('the account-menu trigger is named in every locale, picture or initials', () => {
  const navbar = read('components/Navbar.tsx')
  assert.match(navbar, /<Button variant="ghost" className="relative h-8 w-8 rounded-full" aria-label=\{t\("accountMenu"\)\}>/)
  for (const [locale, expected] of [['en', 'Account menu'], ['fr', 'Menu du compte'], ['nl', 'Accountmenu']]) {
    const t = createTranslator({ locale, messages: { nav: JSON.parse(read(`messages/${locale}/nav.json`)) }, namespace: 'nav' })
    assert.equal(t('accountMenu'), expected)
  }
})

// ── ProjectBookingForm.tsx:5013 (outside diff): reach the address editor ───
test('an out-of-radius address does not block Next (the address is edited on step 4); submission stays guarded', () => {
  const form = read('components/project/ProjectBookingForm.tsx')
  const next = form.slice(form.indexOf('const handleNext = () => {'), form.indexOf('const handleBack = () => {'))
  assert.doesNotMatch(next, /guardOutsideServiceArea\(\)/)
  assert.match(form, /<Button onClick=\{handleNext\} disabled=\{uploadingQuestionIndexes\.size > 0 \|\| uploadingRfqAttachment\}>/)
  const submit = form.slice(form.indexOf('const handleSubmit = async () => {'), form.indexOf('const handleSubmit = async () => {') + 1500)
  assert.match(submit, /if \(!guardOutsideServiceArea\(\)\)/)
  assert.match(form, /disabled=\{loading \|\| isOutsideServiceArea \|\|/)
})
