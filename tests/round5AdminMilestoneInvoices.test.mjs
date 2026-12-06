import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  artifactLabel,
  canGenerateCreditNote,
  canGenerateInvoice,
} from '../lib/admin/paymentInvoiceActions.ts'

// Round 5, Final Touches Part 3 follow-up: on the admin payments list a
// milestone row shows its booking's FIX/SUP documents (BK-2026-000093 and
// -000094 showed none and offered "Generate Invoice").

const bookingInvoice = {
  invoiceScope: 'booking',
  invoiceNumber: 'FIX-2026-000037',
  invoiceUrl: 'https://s3.example/FIX-2026-000037.pdf',
  supplierInvoiceNumber: 'SUP-2026-000034',
}

test('a milestone row of an unfinished booking offers no invoice or credit note', () => {
  const row = { status: 'completed', invoiceScope: 'booking', canGenerateBookingInvoice: false, canGenerateBookingCreditNote: false }
  assert.equal(canGenerateInvoice(row), false)
  assert.equal(canGenerateCreditNote(row), false)
})

test('a milestone row offers the booking invoice only when the backend allows it, and never twice', () => {
  assert.equal(canGenerateInvoice({ status: 'pending', invoiceScope: 'booking', canGenerateBookingInvoice: true }), true)
  assert.equal(canGenerateInvoice({ status: 'completed', ...bookingInvoice, canGenerateBookingInvoice: true }), false)
})

test('a milestone row offers a credit note only when the backend allows it', () => {
  const refunded = { status: 'refunded', refunds: [{}], ...bookingInvoice }
  assert.equal(canGenerateCreditNote(refunded), false)
  assert.equal(canGenerateCreditNote({ ...refunded, canGenerateBookingCreditNote: true }), true)
  assert.equal(canGenerateCreditNote({ ...refunded, canGenerateBookingCreditNote: true, creditNoteNumber: 'CN-1' }), false)
})

test('direct bookings keep the per-row rules', () => {
  assert.equal(canGenerateInvoice({ status: 'completed' }), true)
  assert.equal(canGenerateInvoice({ status: 'authorized' }), true)
  assert.equal(canGenerateInvoice({ status: 'pending' }), false)
  assert.equal(canGenerateInvoice({ status: 'completed', invoiceNumber: 'FIX-1' }), false)
  assert.equal(canGenerateCreditNote({ status: 'partially_refunded', invoiceNumber: 'FIX-1' }), true)
  assert.equal(canGenerateCreditNote({ status: 'completed', invoiceNumber: 'FIX-1' }), false)
})

test('booking documents are labelled as the booking\'s on milestone rows', () => {
  assert.equal(artifactLabel(bookingInvoice, 'Invoice', 'FIX-2026-000037'), 'Booking invoice FIX-2026-000037')
  assert.equal(artifactLabel(bookingInvoice, 'Self-bill', 'SUP-2026-000034'), 'Booking self-bill SUP-2026-000034')
  assert.equal(artifactLabel(bookingInvoice, 'Credit note'), 'Booking credit note')
  assert.equal(artifactLabel({ status: 'completed' }, 'Invoice', 'FIX-1'), 'FIX-1')
  assert.equal(artifactLabel({ status: 'completed' }, 'Invoice'), 'Invoice')
})

test('the payments page uses these rules and labels', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/admin/payments/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /from "@\/lib\/admin\/paymentInvoiceActions"/)
  assert.doesNotMatch(page, /const canGenerateInvoice =/)
  assert.match(page, /artifactLabel\(payment, "Invoice", payment\.invoiceNumber\)/)
  assert.match(page, /artifactLabel\(payment, "Self-bill", payment\.supplierInvoiceNumber\)/)
})
