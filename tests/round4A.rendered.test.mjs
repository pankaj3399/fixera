import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'
register('./swc-loader.mjs', import.meta.url)
process.env.TZ = 'UTC'
const React = await import('react')
const { renderToStaticMarkup } = await import('react-dom/server')
const { createTranslator } = await import('next-intl')

const messagesOf = (locale, ns) => JSON.parse(readFileSync(new URL(`../messages/${locale}/${ns}.json`, import.meta.url), 'utf8'))

// ---------------------------------------------------------------------------
// FT2-15B follow-up: the professional's project-management card shows the
// service address, max range and the country-border setting.
// ---------------------------------------------------------------------------
const { default: ManageProjectCard } = await import('@/components/dashboard/ProjectCard')

function manageCardLabels(locale) {
  const t = createTranslator({ locale, messages: { proProjects: messagesOf(locale, 'proProjects') }, namespace: 'proProjects' })
  return {
    service: (value) => t('manage.card.service', { value }),
    areaOfWork: (value) => t('manage.card.areaOfWork', { value }),
    team: (value) => t('manage.card.team', { value }),
    minMembers: (count, overlap) => t('manage.card.minMembers', { count, overlap }),
    priceModel: (value) => t('manage.card.priceModel', { value }),
    serviceAddress: (value) => t('manage.card.serviceAddress', { value }),
    maxRange: (km) => t('manage.card.maxRange', { km: String(km) }),
    borders: (noBorders) => t(noBorders ? 'manage.card.bordersNotCrossed' : 'manage.card.bordersCrossed'),
    startingFrom: (model, unit, price) => t('manage.card.startingFrom', { model, unit: unit ? `/${unit}` : '', price }),
    noRecordedPrice: t('manage.card.noRecordedPrice'),
    repeatDiscount: (percent) => t('manage.card.repeatDiscount', { percent }),
    counts: (subprojects, options, conditions) => t('manage.card.counts', { subprojects, options, conditions }),
    publishDate: (date) => t('manage.card.publishDate', { date }),
    onHoldDays: (days) => t('manage.card.onHoldDays', { days }),
    submittedOn: (date) => t('manage.card.submittedOn', { date }),
    archivedOn: (date) => t('manage.card.archivedOn', { date }),
    updatedOn: (date) => t('manage.card.updatedOn', { date }),
    adminFeedback: t('manage.card.adminFeedback'),
  }
}

const renderManageCard = (project, locale = 'en') => renderToStaticMarkup(React.createElement(ManageProjectCard, {
  project: { _id: 'p1', title: 'Paint', description: 'd', status: 'published', subprojects: [], ...project },
  formatMoney: (n) => `€${n}`,
  intl: 'en-GB',
  statusBadge: null,
  actionMenu: null,
  labels: manageCardLabels(locale),
}))

test('15B: the manage card shows the recorded service address, max range and border setting', () => {
  const html = renderManageCard({ distance: { address: 'Brusselsesteenweg 1, 1860 Meise, Belgium', maxKmRange: 150, noBorders: true } })
  assert.match(html, /Service address: Brusselsesteenweg 1, 1860 Meise, Belgium/)
  assert.match(html, /Max range: 150 km/)
  assert.match(html, /Don(&#x27;|')t cross country borders/)
  const crossing = renderManageCard({ distance: { address: 'Mortsel', maxKmRange: 50, noBorders: false } })
  assert.match(crossing, /May cross country borders/)
  assert.match(crossing, /Max range: 50 km/)
})

test('15B: a draft without a service area shows dashes, never "undefined km"', () => {
  const html = renderManageCard({ status: 'draft', distance: undefined })
  assert.match(html, /Service address: —/)
  assert.match(html, /Max range: — km/)
  assert.doesNotMatch(html, /undefined|NaN|null km/)
  assert.doesNotMatch(html, /data-card-field="borders"/)
})

test('15B: the card labels exist in every locale', () => {
  for (const locale of ['en', 'fr', 'nl']) {
    const html = renderManageCard({ distance: { address: 'Gent', maxKmRange: 20, noBorders: true } }, locale)
    assert.match(html, /Gent/, locale)
    assert.match(html, /20 km/, locale)
    assert.doesNotMatch(html, /manage\.card\./, `${locale} has a missing key`)
  }
})

// ---------------------------------------------------------------------------
// FT4-4.1: "Duration: NaN hours" on a search card (hour-mode project with a
// buffer, package "standard meeting 2 hours") and search paging.
// ---------------------------------------------------------------------------
const { projectDurationParts, durationCount } = await import('@/lib/packageDuration')
const searchT = (locale) => createTranslator({ locale, messages: { search: messagesOf(locale, 'search') }, namespace: 'search' })
const cardDuration = (locale, execution, buffer) => {
  // Same composition as components/search/ProjectCard.tsx getProjectDuration.
  const t = searchT(locale)
  const parts = projectDurationParts(execution, buffer)
  if (!parts) return null
  const label = (part) => t(part.unit === 'days' ? 'units.days' : 'units.hours', { count: part.count })
  const text = parts.buffer ? t('projectCard.durationWithBuffer', { execution: label(parts.execution), buffer: label(parts.buffer) }) : label(parts.execution)
  return t('projectCard.duration', { duration: text })
}

test('4.1 control: the old "exec+buffer" count is what printed "NaN hours"', () => {
  assert.equal(searchT('en')('units.hours', { count: '2+1' }), 'NaN hours')
})

test('4.1: an hour-mode project with a buffer shows numeric durations in every locale', () => {
  assert.equal(cardDuration('en', { value: 2, unit: 'hours' }, { value: 1, unit: 'hours' }), 'Duration: 2 hours + 1 hour buffer')
  assert.equal(cardDuration('en', { value: 1, unit: 'days' }, undefined), 'Duration: 1 day')
  assert.equal(cardDuration('en', { value: 2, unit: 'hours' }, { value: 0, unit: 'hours' }), 'Duration: 2 hours')
  for (const locale of ['en', 'fr', 'nl']) {
    const text = cardDuration(locale, { value: 2, unit: 'hours' }, { value: 1, unit: 'days' })
    assert.doesNotMatch(text, /NaN|\{|projectCard\./, `${locale}: ${text}`)
  }
})

test('4.1: a missing or non-numeric execution value shows no duration rather than NaN', () => {
  for (const value of [undefined, null, NaN, '2+1', '', Infinity, -1]) {
    assert.equal(projectDurationParts({ value, unit: 'hours' }, { value: 1, unit: 'hours' }), null, String(value))
  }
  assert.deepEqual(projectDurationParts({ value: '3', unit: 'days' }, { value: 'x', unit: 'days' }), { execution: { count: 3, unit: 'days' }, buffer: null })
  assert.equal(durationCount(2), 2)
  assert.equal(durationCount('2+1'), null)
})

test('4.1: every duration label in the app passes a guarded numeric count', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
  // The composed string count is gone.
  assert.doesNotMatch(read('components/search/ProjectCard.tsx'), /`\$\{exec\.value\}\+\$\{buffer\.value\}`|as unknown as number/)
  for (const [file, pattern] of [
    ['components/project/SubprojectComparisonTable.tsx', /const count = durationCount\(duration\?\.value\)/],
    ['components/project/ProjectBookingForm.tsx', /const executionCount = durationCount\(executionSource\?\.value\)/],
    ['app/[ctx]/(pages)/projects/create/page.tsx', /const count = durationCount\(value\)/],
    ['app/[ctx]/(pages)/projects/[id]/ProjectDetailView.tsx', /count: durationCount\(project\.executionDuration\.value\) \?\? 0/],
    ['components/search/PackageDurationLabel.tsx', /count: durationCount\(duration\.value\) \?\? 0/],
  ]) assert.match(read(file), pattern, file)
})

const paging = await import('@/lib/search/searchPaging')

test('4.1: "Load more" is offered only while the server reports further pages', () => {
  const p = (page, total, limit = 20) => paging.readSearchPagination({ page, total, limit, totalPages: Math.ceil(total / limit) }, page)
  assert.equal(paging.hasMoreSearchResults(p(1, 11), 11), false, '11 results fit one page — nothing to load')
  assert.equal(paging.hasMoreSearchResults(p(1, 45), 20), true)
  assert.equal(paging.hasMoreSearchResults(p(2, 45), 40), true)
  assert.equal(paging.hasMoreSearchResults(p(3, 45), 45), false)
  assert.equal(paging.hasMoreSearchResults(p(1, 0), 0), false)
  // A missing/broken pagination block never yields NaN or a phantom page.
  assert.deepEqual(paging.readSearchPagination(undefined, 1), { total: 0, page: 1, limit: 20, totalPages: 0 })
  assert.deepEqual(paging.readSearchPagination({ total: 41, page: 'x', limit: 20 }, 3), { total: 41, page: 3, limit: 20, totalPages: 3 })
})

test('4.1: appended pages keep server order and never duplicate a card', () => {
  const merged = paging.appendSearchPage([{ _id: 'a' }, { _id: 'b' }], [{ _id: 'b' }, { _id: 'c' }, { _id: 'c' }, { _id: 'd' }])
  assert.deepEqual(merged.map((r) => r._id), ['a', 'b', 'c', 'd'])
  assert.deepEqual(paging.mergeContentTranslations({ locale: 'nl', texts: { a: '1' } }, { locale: 'nl', texts: { b: '2' } }), { locale: 'nl', texts: { a: '1', b: '2' } })
  assert.deepEqual(paging.mergeContentTranslations({ locale: 'nl', texts: { a: '1' } }, { locale: 'fr', texts: { b: '2' } }), { locale: 'fr', texts: { b: '2' } })
  assert.equal(paging.mergeContentTranslations(undefined, undefined), undefined)
})

test('4.1: the search page starts every query at page 1, appends on Load more, and drops stale pages', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/search/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /const params = buildSearchParams\(1\);/)
  assert.match(page, /loadMoreSearchParams\(shownSearchQueryRef\.current, nextPage\)/)
  assert.match(page, /setResults\(\(prev\) => appendSearchPage\(prev,/)
  assert.match(page, /generation !== searchGenerationRef\.current\) return;/)
  assert.match(page, /searchGenerationRef\.current \+= 1;/)
  // The result fetch is not keyed on the page number (Load more must not refetch page 1 data).
  const deps = page.slice(page.indexOf('// Fetch results when filters or search type changes'), page.indexOf('const buildSearchParams'))
  assert.doesNotMatch(deps, /pagination\.page/)
  // Both tabs share the same Load more block; the numbered pager is gone.
  assert.match(page, /data-testid="search-load-more"/)
  assert.doesNotMatch(page, /handlePageChange/)
  for (const locale of ['en', 'fr', 'nl']) {
    const t = searchT(locale)
    assert.doesNotMatch(t('page.showingOf', { shown: 20, total: 45 }), /\{|page\./, locale)
    assert.ok(t('page.loadMore'))
  }
  assert.equal(searchT('en')('page.showingOf', { shown: 20, total: 45 }), 'Showing 20 of 45 results')
})

// ---------------------------------------------------------------------------
// FT4-4.2: profile pictures render through one component that falls back to
// the letter when the image cannot load (no more broken-image icons).
// ---------------------------------------------------------------------------
const { default: ProfileImage, shouldShowProfileImage } = await import('@/components/ProfileImage')

test('4.2: ProfileImage shows the picture, or the fallback when absent or after a load error', () => {
  const fallback = React.createElement('span', { className: 'letter' }, 'F')
  const withPicture = renderToStaticMarkup(React.createElement(ProfileImage, { src: 'https://x/p.png?X-Amz-Signature=1', fallback, className: 'h-8' }))
  assert.match(withPicture, /<img[^>]+src="https:\/\/x\/p\.png\?X-Amz-Signature=1"/)
  assert.doesNotMatch(withPicture, /letter/)
  for (const src of [undefined, null, '', '   ']) {
    assert.match(renderToStaticMarkup(React.createElement(ProfileImage, { src, fallback })), /<span class="letter">F<\/span>/)
  }
  assert.equal(shouldShowProfileImage('https://x/a.png', 'https://x/a.png'), false, 'a URL that failed is not retried')
  assert.equal(shouldShowProfileImage('https://x/b.png', 'https://x/a.png'), true, 'a new picture is tried again')
})

test('4.2: every place that shows a user picture uses ProfileImage (chat list, chat header, thread, info panel, profile, header, cards)', () => {
  const files = [
    'components/chat/ChatList.tsx',
    'app/[ctx]/(pages)/chat/page.tsx',
    'components/chat/ChatThread.tsx',
    'components/chat/ChatInfoPanel.tsx',
    'app/[ctx]/(pages)/profile/page.tsx',
    'components/Navbar.tsx',
    'components/search/ProjectCard.tsx',
    'components/search/ProfessionalCard.tsx',
    'app/[ctx]/(pages)/projects/[id]/ProjectDetailView.tsx',
    'components/PopularProjectsCarousel.tsx',
  ]
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    assert.match(source, /<ProfileImage\b/, file)
    // No bare <img>/<Image> bound to a profile picture any more.
    assert.doesNotMatch(source, /<(img|Image)\b[^>]*src=\{[^}]*(profileImage|senderImage|currentUserImage)/, file)
  }
  const navbar = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')
  assert.equal((navbar.match(/src=\{user\?\.profileImage\}/g) || []).length, 2, 'desktop + mobile header avatars')
  const auth = readFileSync(new URL('../contexts/AuthContext.tsx', import.meta.url), 'utf8')
  assert.match(auth, /profileImage\?: string/)
})

// ---------------------------------------------------------------------------
// FT4-4.5 / 4.6: Benefits program — the referral reward is shown in POINTS
// in the referral section as what the user WILL earn; the professional's %
// tile says it is the commission reduction.
// ---------------------------------------------------------------------------
const { componentHarness, elementText } = await import('./helpers/componentHarness.mjs')

function renderReferralCard({ locale = 'en', role = 'customer', data }) {
  const t = createTranslator({ locale, messages: { dashboardWidgets: messagesOf(locale, 'dashboardWidgets') }, namespace: 'dashboardWidgets' })
  const translations = Object.assign((key, values) => t(key, values), { rich: (key, values) => t.rich(key, values) })
  const harness = componentHarness(new URL('../components/dashboard/ReferralCard.tsx', import.meta.url), {
    'next-intl': { useTranslations: () => translations },
    '@/lib/i18n/useErrorMessage': { useErrorMessage: () => () => 'error' },
    sonner: { toast: { success() {}, error() {} } },
    '@/lib/utils': { getAuthToken: () => null },
    '@/contexts/AuthContext': { useAuth: () => ({ user: { role } }) },
    '@/contexts/CurrencyContext': { useCurrency: () => ({ formatMoney: (n) => `€${Number(n).toFixed(2)}` }) },
    '@/lib/i18n/useFormatLocale': { useFormatLocale: () => ({ intl: 'en-GB' }) },
  })
  const tree = harness.render({ referralData: data })
  // Render the nested reward panel(s) too.
  const panels = harness.findAll((node) => typeof node.type === 'function' && node.type.name === 'ReferralRewardPanel')
  const panelText = panels.map((node) => elementText(node.type(node.props))).join(' | ')
  return { text: elementText(tree), panelText, panels, harness }
}

const referralData = { programEnabled: true, referralCode: 'FIX-ABC', referrerRewardAmount: 50, conversionRate: 0.5, points: 20, totalReferrals: 0, pendingReferrals: 0, completedReferrals: 0, referrals: [] }

test('4.5: the referral section states the reward per successful referral in points (customer: with its booking-credit value)', () => {
  const { panelText, panels } = renderReferralCard({ data: referralData })
  assert.equal(panels.length, 1)
  assert.match(panelText, /You will earn per successful referral/)
  assert.match(panelText, /50 points/)
  // 50 points at 1 point = €0.50 → €25.00, never "€50.00".
  assert.match(panelText, /Worth €25\.00 in booking credit/)
  assert.doesNotMatch(panelText, /€50/)
})

test('4.5: a professional sees points for booking credits toward the next level — no euro amount', () => {
  const { panelText } = renderReferralCard({ role: 'professional', data: referralData })
  assert.match(panelText, /50 points/)
  assert.match(panelText, /booking credits toward your next level/)
  assert.doesNotMatch(panelText, /€/)
})

test('4.5: the reward panel is also shown before a code is generated, and in every locale', () => {
  const { panels } = renderReferralCard({ data: { ...referralData, referralCode: undefined } })
  assert.equal(panels.length, 1)
  for (const locale of ['fr', 'nl']) {
    const { panelText } = renderReferralCard({ locale, data: referralData })
    assert.match(panelText, /50 (points|punten)/, locale)
    assert.doesNotMatch(panelText, /referralCard\.|\{/, locale)
  }
})

test('4.5: other referral amounts use the wallet conversion rate instead of 1 point = €1', () => {
  const { text } = renderReferralCard({ data: referralData })
  assert.match(text, /You earn 50 points \(€25\.00 booking credit\)/)
})

test('4.5/4.6: the benefits tiles have no referral-reward money tile and label the pro % as commission reduction', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/dashboard/benefits/page.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /formatMoney\(referralData\?\.referrerRewardAmount/)
  assert.doesNotMatch(page, /benefits\.referralReward|benefits\.currentPerk/)
  assert.match(page, /isCustomer \? t\("benefits\.discounts"\) : t\("benefits\.commissionReduction"\)/)
  assert.match(page, /t\("common\.percent", \{ value: isCustomer \? customerDiscount : professionalCommissionReduction \}\)/)
  assert.match(page, /<ReferralCard referralData=\{referralData\} \/>/)
  const expected = { en: 'Commission reduction', fr: 'Réduction de commission', nl: 'Commissiekorting' }
  for (const locale of ['en', 'fr', 'nl']) {
    const t = createTranslator({ locale, messages: { dashboard: messagesOf(locale, 'dashboard') }, namespace: 'dashboard' })
    assert.equal(t('benefits.commissionReduction'), expected[locale])
    assert.match(t('benefits.commissionReductionHint', { boost: 1.6 }), /x1\.6/)
    // Same label the level highlights already use.
    assert.match(t('benefits.highlights.commissionReduction', { value: '0%' }), new RegExp(expected[locale], 'i'))
  }
})
