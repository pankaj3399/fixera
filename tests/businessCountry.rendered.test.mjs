import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)

const { EU_COUNTRIES, findCountry } = await import('@/lib/countries.ts')

test('a business country is recognised by code or by its name in any site language', () => {
  for (const value of ['BE', 'be', 'Belgium', 'België', 'Belgie', 'BELGIË', 'Belgique', 'Belgien', ' Belgium ']) {
    assert.equal(findCountry(value)?.name, 'Belgium', value)
  }
  assert.equal(findCountry('Pays-Bas')?.code, 'NL')
  assert.equal(findCountry('Duitsland')?.code, 'DE')
  for (const country of EU_COUNTRIES) assert.equal(findCountry(country.name)?.code, country.code)
  for (const value of ['', '  ', null, undefined, 'Atlantis']) assert.equal(findCountry(value), undefined)
})

test('onboarding and profile pick the business country from a list, never free text', () => {
  for (const page of ['professional/onboarding', 'profile']) {
    const source = readFileSync(new URL(`../app/[ctx]/(pages)/${page}/page.tsx`, import.meta.url), 'utf8')
    assert.match(source, /<BusinessCountrySelect/, page)
    assert.doesNotMatch(source, /<Input(?:(?!\/>)[\s\S])*value=\{businessInfo\.country\}/, page)
  }
})
