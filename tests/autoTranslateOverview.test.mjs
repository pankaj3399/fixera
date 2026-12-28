import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'

process.env.NEXT_PUBLIC_BACKEND_URL = 'http://backend.fixture'
register('./swc-loader.mjs', import.meta.url)

const cms = await import('@/lib/cms.ts')
const React = await import('react')
const { renderToStaticMarkup } = await import('react-dom/server')
const { CmsTranslationSummary, TranslationReasons, TranslationRunButtons } = await import('@/components/cms/AutoTranslateOverview.tsx')

const buttons = (props) => {
  const html = renderToStaticMarkup(
    React.createElement(TranslationRunButtons, { allLabel: 'Translate all', busy: null, disabled: false, onRun: () => {}, ...props }),
  )
  return Object.fromEntries(
    [...html.matchAll(/<button([^>]*)data-scope="(\w+)"([^>]*)>(.*?)<\/button>/g)].map(([, before, scope, after, label]) => [
      scope,
      { label, disabled: /disabled=""/.test(before + after) },
    ]),
  )
}

test('next to "Translate all" there is a button for missing and one for failed, with their numbers', () => {
  assert.deepEqual(buttons({ missing: 3, failed: 2 }), {
    all: { label: 'Translate all', disabled: false },
    missing: { label: 'Translate missing (3)', disabled: false },
    failed: { label: 'Retry failed (2)', disabled: false },
  })
})

test('a button with nothing to do is off; an unknown number of missing texts can still be run', () => {
  const none = buttons({ missing: 0, failed: 0 })
  assert.equal(none.missing.disabled, true)
  assert.equal(none.failed.disabled, true)
  assert.equal(none.all.disabled, false)
  assert.deepEqual(buttons({ missing: undefined, failed: 0 }).missing, { label: 'Translate missing', disabled: false })
})

test('each cause of a failure is shown once with its items; CMS items open in the editor', () => {
  const html = renderToStaticMarkup(
    React.createElement(TranslationReasons, {
      title: 'Why translations failed',
      tone: 'failed',
      groups: [{
        code: 'quota_exceeded',
        reason: 'The monthly translation quota is used up.',
        count: 7,
        examples: [{ id: 'abc', label: 'Painting tips', locale: 'nl' }, { label: 'Wall preparation' }],
      }],
    }),
  )
  assert.match(html, /<strong>7×<\/strong> The monthly translation quota is used up\./)
  assert.match(html, /href="\/admin\/cms\/abc\/edit"[^>]*>Painting tips<\/a> \(Dutch\)/)
  assert.match(html, /Wall preparation/)
  assert.match(html, /and 5 more/)
  // An API without reasons, or without failures, shows nothing.
  for (const groups of [undefined, []]) {
    assert.equal(renderToStaticMarkup(React.createElement(TranslationReasons, { title: 'x', tone: 'failed', groups })), '')
  }
})

test('texts that wait for the translation service get their own box', () => {
  const html = renderToStaticMarkup(
    React.createElement(TranslationReasons, {
      title: 'Why texts are still waiting',
      tone: 'waiting',
      groups: [{ code: 'rate_limited', reason: 'Too many requests.', count: 1200, examples: [{ label: 'Wall preparation' }] }],
    }),
  )
  assert.match(html, /amber/)
  assert.match(html, /<strong>1200×<\/strong> Too many requests\./)
  assert.match(html, /and 1199 more/)
})

test('the summary never calls failed items complete or says that 0 are missing', () => {
  const summary = (missing, failed) =>
    renderToStaticMarkup(React.createElement(CmsTranslationSummary, { sources: 7, missing, failed })).replace(/<[^>]+>/g, '').trim()
  assert.equal(summary(0, 0), 'All 7 items have every language.')
  assert.equal(summary(0, 7), '7 of 7 items have a failed translation.')
  assert.equal(summary(0, 1), '1 of 7 items has a failed translation.')
  assert.equal(summary(3, 2), '3 of 7 items are missing a translation, 2 failed.')
  assert.equal(summary(1, 0), '1 of 7 items is missing a translation.')
})

test('a run tells the API which part to translate', async () => {
  const sent = []
  const original = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    sent.push([new URL(String(url)).pathname, JSON.parse(init.body)])
    return new Response(JSON.stringify({ success: true, data: {} }), { status: 202, headers: { 'content-type': 'application/json' } })
  }
  try {
    await cms.adminRunCmsTranslationBackfill('failed')
    await cms.adminRunContentTranslationBackfill('missing')
  } finally {
    globalThis.fetch = original
  }
  assert.deepEqual(sent, [
    ['/api/admin/cms/translation-backfill', { scope: 'failed' }],
    ['/api/admin/content-translations/backfill', { scope: 'missing' }],
  ])
})
