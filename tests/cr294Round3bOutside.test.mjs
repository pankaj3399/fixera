// CodeRabbit "outside diff range" follow-ups on PR #294 (round 3b):
// progress bar exposes its value, checkout re-reads the wallet after the
// initial ?points=N redemption.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'

register('./swc-loader.mjs', import.meta.url)

const React = (await import('react')).default
const { renderToStaticMarkup } = await import('react-dom/server')
const { Progress } = await import('../components/ui/progress.tsx')

test('Progress passes its value to the root so assistive technology reads it', () => {
  const html = renderToStaticMarkup(React.createElement(Progress, { value: 60 }))
  assert.match(html, /aria-valuenow="60"/)
  assert.match(html, /data-state="loading"/)
  assert.match(html, /translateX\(-40%\)/)
})

test('checkout re-reads the wallet after the initial intent reserves ?points=N', () => {
  const page = readFileSync(new URL('../app/[ctx]/bookings/[id]/payment/page.tsx', import.meta.url), 'utf8')
  const refresh = /if \(requestedPointsRef\.current > 0\) setPointsReloadKey\(\(key\) => key \+ 1\);/
  const initial = page.slice(page.indexOf('const intentResult = await ensurePaymentIntent(currentBookingId, bookingInfo, storedCode);'))
  assert.match(initial.slice(0, 520), refresh)
  const scheduleSave = page.slice(page.indexOf('await ensurePaymentIntent(bookingId, updatedBooking);'))
  assert.match(scheduleSave.slice(0, 300), refresh)
})
