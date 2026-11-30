import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire, register } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { transformSync } from '@swc/core'

register('./swc-loader.mjs', import.meta.url)

const require = createRequire(import.meta.url)
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const src = (file) => readFileSync(path.join(root, file), 'utf8')
const code = (file) => src(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const { isInPlacesDropdown, keepOpenOnPlacesDropdown, PLACES_DROPDOWN_Z_INDEX, PLACES_DROPDOWN_SELECTOR } =
  await import('../lib/address/placesDropdown.ts')

// FT2-6A round 4 ("the dropdown list of ALL address fields is unclickable").
// Verified in real Chrome with the real Google widget: a capture mousedown
// preventDefault (round 2) or <body pointer-events:none> (any open modal Radix
// layer) leaves a click on a suggestion selecting nothing; a
// `.pac-container{pointer-events:auto}` rule restores the one-click select.

const fakeElement = (insideDropdown) => ({
  closest: (selector) => (selector === PLACES_DROPDOWN_SELECTOR && insideDropdown ? {} : null),
})

test('the global stylesheet keeps the Google dropdown clickable and above every overlay', () => {
  const css = src('app/globals.css')
  const rule = css.match(/\.pac-container\s*\{([^}]*)\}/)
  assert.ok(rule, 'app/globals.css must style .pac-container')
  assert.match(rule[1], /pointer-events:\s*auto\s*!important/)
  const z = Number(rule[1].match(/z-index:\s*(\d+)\s*!important/)?.[1])
  assert.equal(z, PLACES_DROPDOWN_Z_INDEX)
  // The rule must not be scoped into a Tailwind layer that unlayered utilities beat.
  const beforeRule = css.slice(0, rule.index)
  const opens = (beforeRule.match(/@layer[^{]*\{/g) || []).length
  const depth = [...beforeRule].reduce((d, c) => d + (c === '{') - (c === '}'), 0)
  assert.equal(depth, 0, `.pac-container rule must be top-level (found ${opens} @layer opens before it)`)
})

const walk = (dir, out = []) => {
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, name)
    if (statSync(path.join(root, rel)).isDirectory()) walk(rel, out)
    else if (/\.(tsx?|css)$/.test(name)) out.push(rel)
  }
  return out
}
const appFiles = ['app', 'components', 'hooks', 'lib', 'contexts'].flatMap((d) => walk(d))

test('no layer in the app is stacked above the Google dropdown', () => {
  for (const file of appFiles) {
    for (const [, value] of src(file).matchAll(/\bz-\[(\d+)\]/g)) {
      assert.ok(Number(value) < PLACES_DROPDOWN_Z_INDEX, `${file}: z-[${value}] would cover address suggestions`)
    }
  }
})

test('every Google Places widget in the app is created by the shared hook (one inventory)', () => {
  const creators = appFiles.filter((f) => /new google\.maps\.places\.Autocomplete\b/.test(code(f)))
  assert.deepEqual(creators, ['hooks/usePlacesAutocomplete.ts'])
  const hookUsers = appFiles.filter((f) => /usePlacesAutocomplete\(inputRef/.test(src(f))).sort()
  assert.deepEqual(hookUsers, [
    'components/professional/project-wizard/AddressAutocomplete.tsx',
    'components/search/LocationAutocomplete.tsx',
  ])
  // Every rendered address/location dropdown field goes through those two components.
  const renderers = appFiles.filter((f) => /<(AddressAutocomplete|LocationAutocomplete)\b/.test(src(f))).sort()
  assert.deepEqual(renderers, [
    'app/[ctx]/(pages)/professional/onboarding/page.tsx',
    'app/[ctx]/(pages)/signup/customer/page.tsx',
    'components/HeroSearchForm.tsx',
    'components/professional/project-wizard/Step1BasicInfo.tsx',
    'components/project/ProjectBookingForm.tsx',
    'components/search/SearchFilters.tsx',
    'components/services/ServiceLandingSearch.tsx',
  ])
})

test('nothing in the app cancels a press inside the Google dropdown', () => {
  for (const file of appFiles) {
    const source = src(file)
    if (!/pac-container|isInPlacesDropdown/.test(code(file))) continue
    // The only code allowed to look at the dropdown: the shared helper, the
    // CSS rule, and AddressAutocomplete's observe-only pointer tracker.
    assert.ok([
      'app/globals.css',
      'lib/address/placesDropdown.ts',
      'lib/address/placesAutocomplete.ts',
      'components/professional/project-wizard/AddressAutocomplete.tsx',
      'components/ui/dialog.tsx',
      'components/ui/popover.tsx',
    ].includes(file), `${file} touches the Places dropdown`)
  }
  assert.doesNotMatch(src('components/professional/project-wizard/AddressAutocomplete.tsx'), /preventDefault\(/)
  assert.doesNotMatch(src('components/search/LocationAutocomplete.tsx'), /preventDefault\(|onMouseDown|onBlur/)
})

test('isInPlacesDropdown recognises targets inside the dropdown only', () => {
  assert.equal(isInPlacesDropdown(fakeElement(true)), true)
  assert.equal(isInPlacesDropdown(fakeElement(false)), false)
  assert.equal(isInPlacesDropdown(null), false)
  assert.equal(isInPlacesDropdown({}), false) // text node / window: no closest()
})

test('keepOpenOnPlacesDropdown keeps the layer open for a suggestion press and defers otherwise', () => {
  const seen = []
  const wrapped = keepOpenOnPlacesDropdown((event) => seen.push(event.id))
  let prevented = 0
  wrapped({ id: 'pac', target: fakeElement(true), preventDefault: () => { prevented += 1 } })
  wrapped({ id: 'other', target: fakeElement(false), preventDefault: () => { prevented += 10 } })
  assert.equal(prevented, 1)
  assert.deepEqual(seen, ['other'])
  assert.doesNotThrow(() => keepOpenOnPlacesDropdown()({ target: fakeElement(false), preventDefault() {} }))
})

// Render the real DialogContent / PopoverContent with Radix stubbed, and fire
// the outside handlers Radix would call.
function loadUiModule(file) {
  const code = transformSync(src(file), {
    filename: file,
    jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  }).code
  const primitive = new Proxy({}, { get: (_t, key) => ({ displayName: String(key), $$name: String(key) }) })
  const mod = { exports: {} }
  const load = (name) => {
    if (name === 'react') return { forwardRef: (render) => ({ render }) }
    if (name === 'react/jsx-runtime') return require('react/jsx-runtime')
    if (name.startsWith('@radix-ui/')) return primitive
    if (name === 'next-intl') return { useTranslations: () => (key) => key }
    if (name === '@/hooks/useVisiblePathname') return { useVisiblePathname: () => '/' }
    if (name === 'lucide-react') return { X: 'X' }
    if (name === '@/lib/utils') return { cn: (...c) => c.filter(Boolean).join(' ') }
    if (name === '@/lib/address/placesDropdown') return { keepOpenOnPlacesDropdown }
    throw new Error(`unexpected import ${name}`)
  }
  new Function('require', 'module', 'exports', code)(load, mod, mod.exports)
  return mod.exports
}

const findByType = (node, name) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) { for (const n of node) { const f = findByType(n, name); if (f) return f } return null }
  if (node.type?.$$name === name) return node
  return findByType(node.props?.children, name)
}

for (const [file, exportName] of [['components/ui/dialog.tsx', 'DialogContent'], ['components/ui/popover.tsx', 'PopoverContent']]) {
  test(`${exportName}: a press on a Google suggestion never dismisses the layer; other outside presses still reach the caller`, () => {
    const ui = loadUiModule(file)
    const calls = []
    const tree = ui[exportName].render({
      children: 'x',
      onPointerDownOutside: () => calls.push('pointer'),
      onInteractOutside: () => calls.push('interact'),
      onFocusOutside: () => calls.push('focus'),
    }, null)
    const content = findByType(tree, 'Content')
    assert.ok(content, 'Content rendered')
    for (const handler of ['onPointerDownOutside', 'onInteractOutside', 'onFocusOutside']) {
      let prevented = false
      content.props[handler]({ target: fakeElement(true), preventDefault: () => { prevented = true } })
      assert.equal(prevented, true, `${handler} must keep the layer open`)
    }
    assert.deepEqual(calls, [])
    for (const handler of ['onPointerDownOutside', 'onInteractOutside', 'onFocusOutside']) {
      content.props[handler]({ target: fakeElement(false), preventDefault: () => {} })
    }
    assert.deepEqual(calls, ['pointer', 'interact', 'focus'])
    // Without caller handlers the guard is still installed.
    const bare = findByType(ui[exportName].render({ children: 'x' }, null), 'Content')
    let prevented = false
    bare.props.onPointerDownOutside({ target: fakeElement(true), preventDefault: () => { prevented = true } })
    assert.equal(prevented, true)
  })
}
