/**
 * Invoice actions on the admin payments list. A milestone booking has one
 * payment row per milestone, but its FIX/SUP invoice and credit notes cover
 * the whole booking: the backend sends them on every milestone row with
 * `invoiceScope: "booking"` and says whether the booking may be invoiced or
 * credited yet. Direct bookings keep the per-row rules.
 */
export interface PaymentInvoiceFields {
  status: string
  invoiceNumber?: string
  invoiceUrl?: string
  invoiceUblUrl?: string
  creditNoteNumber?: string
  creditNoteUrl?: string
  creditNoteUblUrl?: string
  supplierCreditNoteNumber?: string
  supplierCreditNoteUrl?: string
  supplierCreditNoteUblUrl?: string
  refunds?: unknown[]
  invoiceScope?: "booking"
  canGenerateBookingInvoice?: boolean
  canGenerateBookingCreditNote?: boolean
}

export const isBookingLevelInvoice = (p: PaymentInvoiceFields) => p.invoiceScope === "booking"

export const hasInvoiceArtifact = (p: PaymentInvoiceFields) =>
  Boolean(p.invoiceUrl || p.invoiceNumber || p.invoiceUblUrl)

export const hasCreditNoteArtifact = (p: PaymentInvoiceFields) =>
  Boolean(p.creditNoteUrl || p.creditNoteNumber || p.creditNoteUblUrl || p.supplierCreditNoteUrl || p.supplierCreditNoteNumber || p.supplierCreditNoteUblUrl)

const hasRefundForCreditNote = (p: PaymentInvoiceFields) =>
  p.status === "refunded" ||
  p.status === "partially_refunded" ||
  (p.refunds?.length ?? 0) > 0

export const canGenerateInvoice = (p: PaymentInvoiceFields) =>
  !hasInvoiceArtifact(p) &&
  (isBookingLevelInvoice(p)
    ? p.canGenerateBookingInvoice === true
    : p.status === "authorized" || p.status === "completed")

export const canGenerateCreditNote = (p: PaymentInvoiceFields) =>
  hasInvoiceArtifact(p) &&
  !hasCreditNoteArtifact(p) &&
  (isBookingLevelInvoice(p) ? p.canGenerateBookingCreditNote === true : hasRefundForCreditNote(p))

/** "FIX-2026-000037" on a direct row, "Booking invoice FIX-2026-000037" on a milestone row. */
export const artifactLabel = (p: PaymentInvoiceFields, documentName: string, documentNumber?: string) => {
  if (!isBookingLevelInvoice(p)) return documentNumber || documentName
  const name = `Booking ${documentName.charAt(0).toLowerCase()}${documentName.slice(1)}`
  return documentNumber ? `${name} ${documentNumber}` : name
}
