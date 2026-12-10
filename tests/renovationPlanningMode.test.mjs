import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)
const { renovationPlanningForm, resolveRenovationPlanningMode } = await import('../lib/renovationPlanningMode.ts')

test('Renovation planning: a project saved before the choice existed stays Fixtract-managed', () => {
  // The model stored fixeraManaged false by default; the scheduler planned it anyway.
  const legacy = { fixeraManaged: false, resources: ['planner'] }
  assert.equal(resolveRenovationPlanningMode(legacy), 'fixtract')
  assert.deepEqual(renovationPlanningForm(legacy), { mode: 'fixtract', fixeraManaged: true, resources: ['planner'] })
  assert.equal(resolveRenovationPlanningMode(undefined), 'fixtract')
})

test('Renovation planning: only an explicit offline choice is offline, and the wizard saves the mode', () => {
  assert.equal(resolveRenovationPlanningMode({ mode: 'offline', fixeraManaged: false }), 'offline')
  assert.deepEqual(renovationPlanningForm({ resources: ['p'] }, 'offline'), { mode: 'offline', fixeraManaged: false, resources: ['p'] })
  // New projects start Fixtract-managed with the mode set.
  assert.deepEqual(renovationPlanningForm(null), { mode: 'fixtract', fixeraManaged: true, resources: [] })
  const create = readFileSync(new URL('../app/[ctx]/(pages)/projects/create/page.tsx', import.meta.url), 'utf8')
  assert.match(create, /renovationPlanning: renovationPlanningForm\(null\)/)
  assert.match(create, /renovationPlanning: renovationPlanningForm\(project\.renovationPlanning\)/)
  const step1 = readFileSync(new URL('../components/professional/project-wizard/Step1BasicInfo.tsx', import.meta.url), 'utf8')
  assert.match(step1, /checked=\{planningMode === 'fixtract'\}/)
})
