import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const messages = (locale, file) => JSON.parse(read(`messages/${locale}/${file}.json`))
const LOCALES = ['nl', 'fr']

test('project page on a phone: pictures, info, subprojects, options, professional, hours, warranty, conditions, FAQ, reviews', () => {
  const source = read('app/[ctx]/(pages)/projects/[id]/ProjectDetailView.tsx')
  const order = [
    'project.media.images.length > 0', "ct(project.title)}\n                    </CardTitle>", '<SubprojectComparisonTable',
    "t('page.addOnOptions')", '<ProvidedByCard', "t('page.workingHoursTitle')", "t('page.qualityTitle')",
    "t('page.customerPresenceTitle')", "t('page.faqTitle')", "t('page.reviewsTitle')",
  ]
  const layout = source.slice(source.indexOf('{/* Main Content */}'))
  order.forEach((marker, index) => {
    const at = layout.indexOf(marker)
    assert.ok(at > 0, `${marker} is on the page`)
    const marked = [...layout.matchAll(/order-(\d+)[^'"]*lg:order-none/g)]
      .map((match) => ({ position: Number(match[1]), distance: Math.abs(match.index - at) }))
      .sort((a, b) => a.distance - b.distance)[0]
    assert.equal(marked.position, index + 1, marker)
  })
  // Below lg both columns dissolve, otherwise the order only applies inside each column.
  assert.equal((source.match(/'contents [^']*lg:block/g) || []).length, 2)
})

test('the home search always looks for projects and has no type dropdown', () => {
  const source = read('components/HeroSearchForm.tsx')
  assert.match(source, /params\.set\('type', 'projects'\)/)
  assert.doesNotMatch(source, /ui\/select|searchType, set/)
  for (const locale of ['en', ...LOCALES]) assert.equal(messages(locale, 'home').search.typeProjects, undefined)
})

test('service dropdowns show the translated name and keep the stored value', () => {
  const files = [
    'app/[ctx]/(pages)/dashboard/disputes/page.tsx', 'app/[ctx]/(pages)/dashboard/warranty-claims/page.tsx',
    'app/[ctx]/(pages)/professional/projects/manage/page.tsx', 'components/dashboard/CustomerDashboard.tsx',
    'components/dashboard/ProfessionalBookingsQuotesManager.tsx', 'app/[ctx]/(pages)/dashboard/payments/page.tsx',
  ]
  for (const file of files) {
    const options = [...read(file).matchAll(/<SelectItem key=\{(svc|service)\} value=\{\1\}>([\s\S]*?)<\/SelectItem>/g)]
    assert.ok(options.length > 0, `${file} has a service dropdown`)
    for (const [, variable, label] of options) assert.ok(label.includes(`serviceName(${variable})`), `${file}: ${label}`)
  }
})

test('every suggestion of the project wizard has its own Dutch and French text', () => {
  const english = messages('en', 'projectWizardSteps').templates
  const known = new Set(Object.values(english))
  const wizard = 'components/professional/project-wizard/'
  const blocks = [
    ['Step3ExtraOptions.tsx', 'const PREDEFINED_EXTRA_OPTIONS', 'const CUSTOMER_PRESENCE_OPTIONS'],
    ['Step5RFQQuestions.tsx', 'const RFQ_QUESTION_TEMPLATES', 'const QUESTION_TYPE_ICONS'],
    ['Step6PostBookingQuestions.tsx', 'const POST_BOOKING_QUESTION_TEMPLATES', 'const QUESTION_TYPE_ICONS'],
  ]
  for (const [file, from, to] of blocks) {
    const source = read(wizard + file)
    const block = source.slice(source.indexOf(from), source.indexOf(to))
    const texts = [...block.matchAll(/(?:name|description|question): '([^']+)'/g)].map((match) => match[1])
    for (const [, options] of block.matchAll(/options: \[([^\]]+)\]/g)) texts.push(...[...options.matchAll(/'([^']+)'/g)].map((match) => match[1]))
    assert.ok(texts.length > 5, file)
    for (const text of texts) assert.ok(known.has(text), `${file}: "${text}" has no translation key`)
  }
  for (const locale of LOCALES) {
    const translated = messages(locale, 'projectWizardSteps').templates
    assert.deepEqual(Object.keys(translated), Object.keys(english))
    for (const [key, text] of Object.entries(translated)) {
      assert.ok(text.trim(), `${locale}.${key}`)
      if (/[a-z]+ [a-z]+ [a-z]+/.test(english[key])) assert.notEqual(text, english[key], `${locale}.${key} is still English`)
    }
  }
})

test('fetched catalogue translations change the label only, and a Dutch map never shows on a French page', async () => {
  const { mergeContentTranslations, translateContentText } = await import('../lib/contentTranslations.ts')
  const nl = { locale: 'nl', texts: { 'New build': 'Nieuwbouw' } }
  assert.equal(translateContentText(mergeContentTranslations(undefined, nl), 'New build'), 'Nieuwbouw')
  assert.equal(translateContentText(mergeContentTranslations(nl, { locale: 'fr', texts: {} }), 'New build'), 'New build')
})

test('the ready-made confirmation message of the wizard is in the selected language', () => {
  const source = read('components/professional/project-wizard/Step7CustomMessage.tsx')
  assert.doesNotMatch(source, /Thank you for|Booking Confirmed/)
  const { step7: english } = messages('en', 'projectWizardSteps')
  for (const locale of LOCALES) {
    const { step7 } = messages(locale, 'projectWizardSteps')
    for (const key of ['generatedTitle', 'templateMessage']) assert.notEqual(step7[key], english[key], `${locale} ${key}`)
    assert.equal(step7.templateMessage.split('\n').length, english.templateMessage.split('\n').length, locale)
  }
})

test('the chat search ignores accents, special letters and the kind of apostrophe', async () => {
  const { plainText } = await import('../lib/search/plainText.ts')
  for (const [name, typed] of [['Hélène', 'helene'], ['Łukasz', 'lukasz'], ['Yılmaz', 'yilmaz'], ['İbrahim', 'ibrahim'], ['D’Haene', "d'haene"], ['Gros Œuvre', 'gros oeuvre'], ['Guðmundur Þór', 'gudmundur thor']]) {
    assert.equal(plainText(name), typed)
  }
})
