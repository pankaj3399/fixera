import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createTranslator } from 'next-intl'

// Round 4 staging O1 (client 4.5): a professional's points are booking credits
// toward the next level, not euros, yet the Points tile said "Reward value €81.00".

const messagesOf = (locale, ns) => JSON.parse(readFileSync(new URL(`../messages/${locale}/${ns}.json`, import.meta.url), 'utf8'))
const page = readFileSync(new URL('../app/[ctx]/(pages)/dashboard/benefits/page.tsx', import.meta.url), 'utf8')

test('O1: the Points tile shows a € value only to customers; professionals see booking credits toward the next level', () => {
  const tile = page.slice(page.indexOf('id="wallet-balance"'), page.indexOf('data-testid="benefits-perk-label"'))
  assert.match(tile, /isCustomer\s*\?\s*t\("benefits\.rewardValue", \{ amount: formatMoney\(rewardValue\) \}\)\s*:\s*t\("benefits\.pointsHintProfessional"\)/)
  // The professional's euroValue is never formatted as money on this page.
  assert.doesNotMatch(page, /professionalData\?\.points\?\.euroValue/)
})

test('O1: the professional points hint exists in every locale and names no currency', () => {
  for (const locale of ['en', 'fr', 'nl']) {
    const t = createTranslator({ locale, messages: { dashboard: messagesOf(locale, 'dashboard') }, namespace: 'dashboard' })
    const hint = t('benefits.pointsHintProfessional')
    assert.ok(hint && !hint.includes('benefits.'), locale)
    assert.doesNotMatch(hint, /€|EUR|\{amount\}/, locale)
  }
})
