import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)

const { labelWithCount, parseFacetCounts } = await import('@/lib/admin/marketing.ts')
const {
  DEFAULT_LEAD_DIRECTION,
  DEFAULT_LEAD_SORT,
  LEAD_STATUS_FILTERS,
  LEAD_STATUS_FILTER_LABELS,
  leadListHasFilters,
  leadListParams,
  requestLeadList,
} = await import('@/lib/admin/marketingLeads.ts')
const { messageFromApiBody } = await import('@/lib/apiErrors.ts')

const readSource = (relativePath) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8')

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const filters = (overrides = {}) => ({
  q: '',
  country: 'all',
  locale: 'all',
  service: 'all',
  status: 'all',
  sort: DEFAULT_LEAD_SORT,
  direction: DEFAULT_LEAD_DIRECTION,
  ...overrides,
})

test('facet counts parse server lists and label every option once loaded', () => {
  const counts = parseFacetCounts([
    { value: 'BE', count: 4 },
    { value: 'NL', count: '2' },
    { value: '', count: 9 },
    { value: 'FR', count: -1 },
    null,
    'junk',
  ])
  assert.deepEqual(counts, { BE: 4, NL: 2 })
  assert.deepEqual(parseFacetCounts(undefined), {})
  assert.equal(labelWithCount('Belgium (BE)', counts, 'BE'), 'Belgium (BE) (4)')
  assert.equal(labelWithCount('Germany (DE)', counts, 'DE'), 'Germany (DE) (0)')
  assert.equal(labelWithCount('Belgium (BE)', null, 'BE'), 'Belgium (BE)')
})

test('lead status filter matches the Status column and reaches the server', () => {
  assert.deepEqual([...LEAD_STATUS_FILTERS], ['eligible', 'suppressed'])
  assert.deepEqual(LEAD_STATUS_FILTER_LABELS, { eligible: 'Active lead', suppressed: 'Suppressed' })
  const tableSource = readSource('components/admin/marketing/LeadTable.tsx')
  assert.match(tableSource, /"Suppressed" : "Active lead"/)

  assert.equal(leadListParams(filters({ status: 'suppressed' }), 1, 25).get('suppression'), 'suppressed')
  assert.equal(leadListParams(filters({ status: 'eligible' }), 1, 25).get('suppression'), 'eligible')
  assert.equal(leadListParams(filters(), 1, 25).get('suppression'), null)
  assert.equal(leadListParams(filters({ status: 'bogus' }), 1, 25).get('suppression'), null)
  assert.equal(leadListHasFilters(filters()), false)
  assert.equal(leadListHasFilters(filters({ status: 'suppressed' })), true)
})

test('lead list request reads the counts for every dropdown', async () => {
  const fetchImpl = async () =>
    jsonResponse(200, {
      success: true,
      data: {
        leads: [],
        pagination: { page: 1, limit: 25, total: 6, totalPages: 1 },
        facets: {
          country: [{ value: 'BE', count: 4 }, { value: 'NL', count: 2 }],
          locale: [{ value: 'nl', count: 4 }],
          service: [{ value: 'plumbing', count: 5 }],
          suppression: { eligible: 3, suppressed: 3 },
        },
      },
    })
  const page = await requestLeadList(new URLSearchParams(), { apiBase: 'http://backend.test', fetchImpl })
  assert.deepEqual(page.facets, {
    country: { BE: 4, NL: 2 },
    locale: { nl: 4 },
    service: { plumbing: 5 },
    status: { eligible: 3, suppressed: 3 },
  })

  const withoutFacets = await requestLeadList(new URLSearchParams(), {
    apiBase: 'http://backend.test',
    fetchImpl: async () =>
      jsonResponse(200, { success: true, data: { leads: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 1 } } }),
  })
  assert.equal(withoutFacets.facets, null)
})

test('leads and subscribers pages show a count next to every filter option', () => {
  const leads = readSource('app/[ctx]/(pages)/admin/campaigns/leads/page.tsx')
  assert.match(leads, /aria-label="Filter leads by status"/)
  assert.match(leads, /LEAD_STATUS_FILTERS\.map/)
  for (const facet of ['country', 'locale', 'service', 'status']) {
    assert.match(leads, new RegExp(`labelWithCount\\([^)]*facets\\?\\.${facet}`))
  }
  assert.match(leads, /setFacets\(result\.facets\)/)

  const subscribers = readSource('app/[ctx]/(pages)/admin/campaigns/subscribers/page.tsx')
  for (const facet of ['region', 'locale', 'service']) {
    assert.match(subscribers, new RegExp(`labelWithCount\\([^)]*facets\\?\\.${facet}`))
  }
  assert.match(subscribers, /labelWithCount\("Active", facets\?\.status, "active"\)/)
  assert.match(subscribers, /labelWithCount\("Unsubscribed", facets\?\.status, "unsubscribed"\)/)
})

test('campaign cards offer Duplicate, which posts to the server and opens the copy', () => {
  const source = readSource('app/[ctx]/(pages)/admin/campaigns/page.tsx')
  assert.match(source, /\/api\/admin\/marketing-campaigns\/\$\{id\}\/duplicate`,\s*\{ method: "POST" \}/)
  assert.match(source, /openEdit\(json\.data as Campaign\)/)
  assert.match(source, /onClick=\{\(\) => void handleDuplicate\(campaign\._id\)\}/)
  assert.match(source, />\s*Duplicate\s*</)
  // Duplicate is a write action and is offered for every status, sent included.
  assert.match(source, /\{canWrite \? \(\s*<Button[\s\S]{0,200}handleDuplicate/)
})

test('campaign send failures from the server reach the admin verbatim', () => {
  for (const message of [
    "Brevo blocked this server's IP address 203.0.113.9. In Brevo, open Security > Authorised IPs and either add this address or deactivate IP blocking, because the server's address changes between requests.",
    'Brevo did not accept the BREVO_API_KEY set on the server (Key not found). Create a new key in Brevo and update BREVO_API_KEY.',
    'FROM_EMAIL updates@example.test is not a verified sender in Brevo. Add and verify it in Brevo under Senders, domains and dedicated IPs, or set FROM_EMAIL to a sender that is already verified there.',
    'FROM_EMAIL is not set on the server. Set it to a sender address that is verified in Brevo, then send again.',
    'BREVO_API_KEY is not set on the server. Add the Brevo key to the server environment, or set MARKETING_CAMPAIGN_DRY_RUN=true to test without sending.',
    "Brevo refused the campaign send: You don't have enough credit to send your campaign. Please update your plan. Check the Brevo plan and credits.",
    'Brevo template must begin with a localized en greeting using {{ contact.FIRSTNAME }}',
    'Brevo is still importing the contacts for this campaign. Send it again in a few minutes; the imported contacts are kept.',
  ]) {
    assert.equal(messageFromApiBody({ success: false, msg: message }, 'Send failed'), message)
  }
})
