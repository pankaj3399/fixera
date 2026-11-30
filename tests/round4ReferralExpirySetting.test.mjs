import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../app/[ctx]/(pages)/admin/referral/page.tsx', import.meta.url), 'utf8')

test('4.4: the admin Referrals page has no "Reward Expiry (months)" setting', () => {
  assert.doesNotMatch(page, /Reward Expiry/)
  assert.doesNotMatch(page, /value=\{config\.creditExpiryMonths\}/)
  assert.doesNotMatch(page, /creditExpiryMonths: number/)
})

test('4.4: it points to Loyalty & Points and never sends the retired field', () => {
  assert.match(page, /data-testid="referral-points-expiry-note"/)
  assert.match(page, /router\.push\('\/admin\/loyalty\/config'\)/)
  assert.match(page, /JSON\.stringify\(\{ \.\.\.config, creditExpiryMonths: undefined \}\)/)
})

test('4.3: the Benefits Program card reads the fresh expiry from the benefits endpoints', () => {
  const card = readFileSync(new URL('../components/dashboard/BenefitsProgramCard.tsx', import.meta.url), 'utf8')
  // The backend returns points.expiryDate (= pointsExpiry) on both endpoints.
  assert.match(card, /customerData\?\.points\?\.expiryDate \?\? user\.pointsExpiry/)
  assert.match(card, /professionalData\?\.points\?\.expiryDate \?\? user\.pointsExpiry/)
})
