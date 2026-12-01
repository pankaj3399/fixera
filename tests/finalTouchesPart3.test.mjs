import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { hooks, loadComponent, findAll, common, ui, settle } from './reviewComponentHarness.mjs'

register('./swc-loader.mjs', import.meta.url)

const { bookingCalendarEventType } = await import('../lib/calendar/bookingEvents.ts')
const { filterDisputeOverviewRows, isDisputeOverviewRow } = await import('../lib/admin/disputeFilters.ts')

test('pending bookings stay blue, booked/in-progress stay coherent, completed is new', () => {
  for (const status of ['booked', 'payment_pending', 'quoted', 'rescheduling_requested', 'dispute', undefined, null, '']) {
    assert.equal(bookingCalendarEventType(status), 'booking', `pending blue for ${String(status)}`)
  }
  assert.equal(bookingCalendarEventType('in_progress'), 'booking-active')
  assert.equal(bookingCalendarEventType('professional_completed'), 'booking-active')
  assert.equal(bookingCalendarEventType('completed'), 'booking-completed')
})

test('cancelled, refunded and rejected bookings are hidden from the calendar', () => {
  for (const status of ['cancelled', 'refunded', 'quote_rejected']) {
    assert.equal(bookingCalendarEventType(status), null)
  }
})

test('dispute overview keeps only dispute-status bookings; external escalations are a separate queue', () => {
  const rows = [
    { _id: 'a', status: 'dispute' },
    { _id: 'b', status: 'professional_completed' },
    { _id: 'c', status: 'completed' },
    { _id: 'd', status: 'booked' },
    { _id: 'e', status: 'completed', source: 'warranty' },
    { _id: 'f', status: 'booked', source: 'refund' },
  ]
  assert.ok(isDisputeOverviewRow(rows[0]))
  assert.ok(!isDisputeOverviewRow(rows[1]))
  assert.ok(!isDisputeOverviewRow(rows[2]))
  // Warranty/refund rows are never booking-dispute rows (own section, own counts).
  assert.ok(!isDisputeOverviewRow(rows[4]))
  assert.deepEqual(filterDisputeOverviewRows(rows).map((row) => row._id), ['a'])
  assert.deepEqual(filterDisputeOverviewRows(null), [])
})

test('chat open/select flow loads lists and threads, admin reselect forces reload', async () => {
  const { readFileSync } = await import('node:fs')
  const widget = readFileSync(new URL('../components/chat/ChatWidget.tsx', import.meta.url), 'utf8')
  // Opening from the floating button refreshes the conversation list.
  assert.match(widget, /void loadConversationList\(true\)/)
  // Clicking a conversation selects it through a single handler...
  assert.match(widget, /onSelect=\{\(conversationId\) => \{\s+selectConversation\(conversationId\);\s+\}\}/)
  // ...which reloads messages even when re-selecting the open conversation.
  assert.match(widget, /selectedConversationIdRef\.current === conversationId/)
  assert.match(widget, /void loadMessages\(conversationId, true\)/)
  // Launcher opens with a conversation id ensure the list resolves it.
  assert.match(widget, /if \(detail\.conversationId\) \{[\s\S]*?void loadConversationList\(false\)/)

  const adminChat = readFileSync(new URL('../app/[ctx]/(pages)/admin/chat/page.tsx', import.meta.url), 'utf8')
  assert.match(adminChat, /setReloadKey\(\(key\) => key \+ 1\)/)
  assert.match(adminChat, /}, \[conversationId, reloadKey\]\)/)
  assert.doesNotMatch(adminChat, /if \(id === selectedId\) return/)
})

test('search page wires relevance sort, preserves backend result order, and connects dispute/calendar consumers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { readFileSync } = await import('node:fs')
  const page = readFileSync(new URL('../app/[ctx]/(pages)/search/page.tsx', import.meta.url), 'utf8')
  // Server owns relevance order globally (pre-pagination slice): the client
  // must send the param and keep backend order untouched.
  assert.match(page, /if \(filters\.sortBy\) params\.append\('sortBy', filters\.sortBy\)/)
  assert.match(page, /sortBy: 'relevant'/)
  assert.doesNotMatch(page, /rankResultsByRelevance/)
  assert.doesNotMatch(page, /lib\/search\/relevance/)

  const previousFetch = globalThis.fetch
  try {
    for (const type of ['projects', 'professionals']) {
      const state = hooks(), requests = []
      const ProjectCard = () => null, ProfessionalCard = () => null
      const orderedResults = [{ _id: 'b', title: 'Zulu' }, { _id: 'a', title: 'Alpha' }, { _id: 'c', title: 'Middle' }]
      globalThis.fetch = async url => {
        requests.push(String(url))
        return { ok: true, json: async () => ({ results: structuredClone(orderedResults), pagination: { total: 3, page: 1, limit: 20, totalPages: 1 } }) }
      }
      const Page = loadComponent('../app/[ctx]/(pages)/search/page.tsx', {
        ...common, react: state.api,
        'next/navigation': { useSearchParams: () => new URLSearchParams(`type=${type}`) },
        '@/components/ui/tabs': ui,
        '@/components/search/ProfessionalCard': { __esModule: true, default: ProfessionalCard },
        '@/components/search/ProjectCard': { __esModule: true, default: ProjectCard },
        '@/components/search/SearchFilters': { __esModule: true, default: () => null },
        '@/components/search/SearchSortSelect': { __esModule: true, default: () => null },
        '@/components/i18n/ContentTranslationsProvider': { ContentTranslationsProvider: ({ children }) => children },
        '@/hooks/useFilterOptions': { useFilterOptions: () => ({ filterOptions: {} }) },
        '@/hooks/useCustomerPricing': { useCustomerPricing: () => ({ customerPrice: value => value, originalPrice: value => value }) },
        '@/hooks/useFavoriteStatus': { useFavoriteStatus: () => ({}) },
        '@/lib/analytics': { trackProjectSearch() {} },
        '@/contexts/AuthContext': { useAuth: () => ({ user: null, loading: false }) },
        '@/contexts/CurrencyContext': { useCurrency: () => ({ convertToEur: value => value }) },
        '@/lib/utils': { getAuthToken: () => null },
        '@/lib/search/searchPaging': await import('../lib/search/searchPaging.ts'),
      })
      const Inner = Page().props.children.type
      const render = () => { const tree = state.render(() => Inner()); state.flush(); return tree }
      try {
        render(); t.mock.timers.tick(300); await settle()
        const tree = render()
        assert.equal(new URL(requests[0]).searchParams.get('sortBy'), 'relevant')
        const cards = findAll(tree, node => node.type === (type === 'projects' ? ProjectCard : ProfessionalCard))
        assert.deepEqual(cards.map(card => (card.props.project || card.props.professional)._id), ['b', 'a', 'c'], 'render backend ordering unchanged')
      } finally { state.unmount() }
    }
  } finally { globalThis.fetch = previousFetch }


  const filters = readFileSync(new URL('../components/search/SearchFilters.tsx', import.meta.url), 'utf8')
  assert.match(filters, /if \(keywordDraft\.trim\(\) === filters\.query\) return/)
  assert.match(filters, /onFilterChange\('query', keywordDraft\.trim\(\)\)/)
  assert.match(filters, /onFilterChange\('query', ''\)/)
  assert.match(filters, /filters\.keyword/)

  const disputes = readFileSync(new URL('../app/[ctx]/(pages)/admin/disputes/page.tsx', import.meta.url), 'utf8')
  assert.match(disputes, /buildDisputeOverview\(\{ disputes, externalDisputes: externalRows, view: statusFilter, page \}\)/)
  assert.match(disputes, /visibleDisputes\.length === 0/)
  assert.match(disputes, /visibleDisputes\.map\(\(d\) => renderDisputeCard\(d\)\)/)
  // List-scoped count derives from the filtered list; analytics cards stay server-driven.
  assert.match(disputes, /Showing \{visibleDisputes\.length\}/)

  const employeeAvailability = readFileSync(new URL('../components/EmployeeAvailability.tsx', import.meta.url), 'utf8')
  assert.match(employeeAvailability, /bookingCalendarEventType\(range\.status[,)]/)
  assert.match(employeeAvailability, /status\?: string/)

  const teamManagement = readFileSync(new URL('../components/TeamManagement.tsx', import.meta.url), 'utf8')
  assert.match(teamManagement, /bookingCalendarEventType\(range\.status[,)]/)
  assert.match(teamManagement, /status\?: string/)

  const professionalProject = readFileSync(new URL('../app/[ctx]/(pages)/professional/projects/[id]/page.tsx', import.meta.url), 'utf8')
  assert.match(professionalProject, /bookingCalendarEventType\(booking\.status\)/)
  assert.doesNotMatch(professionalProject, /type: 'booking',\n\s+title: booking\.project/)

  const calendar = readFileSync(
    new URL('../components/calendar/WeeklyAvailabilityCalendar.tsx', import.meta.url),
    'utf8',
  )
  assert.match(calendar, /booking-active/)
  assert.match(calendar, /booking-completed/)
  assert.match(calendar, /eventTitles\.bookingPending/)
  assert.match(calendar, /eventTitles\.bookingActive/)
  assert.match(calendar, /eventTitles\.bookingCompleted/)

  const profile = readFileSync(new URL('../app/[ctx]/(pages)/profile/page.tsx', import.meta.url), 'utf8')
  assert.match(profile, /bookingCalendarEventType\(booking\?\.status[,)]/)
  assert.doesNotMatch(profile, /!\['completed', 'cancelled', 'refunded'\]/)
})

test('FT3 #8: completed bookings have their own colour, distinct from personal blocks and pending bookings', () => {
  const calendar = readFileSync(new URL('../components/calendar/WeeklyAvailabilityCalendar.tsx', import.meta.url), 'utf8')
  const styleOf = (type) => {
    const match = new RegExp(`(?:'${type}'|\\b${type}): \\{\\s*gradient: '([^']+)',\\s*badge: '([^']+)'`).exec(calendar)
    assert.ok(match, `${type} style found`)
    return { gradient: match[1], badge: match[2] }
  }
  const completed = styleOf('booking-completed')
  for (const other of ['personal', 'booking', 'booking-active', 'company', 'support', 'booking-buffer']) {
    const style = styleOf(other)
    assert.notEqual(completed.badge, style.badge, `completed badge differs from ${other}`)
    const hue = (gradient) => gradient.match(/from-([a-z]+)-/)[1]
    assert.notEqual(hue(completed.gradient), hue(style.gradient), `completed hue differs from ${other}`)
  }
  assert.doesNotMatch(completed.gradient, /emerald|teal|green|lime/)
})

test('FT2 #10a: the professional payouts status filter offers partially refunded with its count', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/dashboard/payments/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /<SelectItem value="partially_refunded">\{withFacetCount\(t\('payments\.status\.partiallyRefunded'\), txStatusCounts, 'partially_refunded'\)\}<\/SelectItem>/)
})
