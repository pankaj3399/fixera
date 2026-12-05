import type { QuotationVersionDto } from '@/types/bookingDetails'
import { recordedQuotationPricing } from './quotationPricing'
import { calculateQuoteVersionVatTotals, type VatPricingTotals, type VatQuoteVersionLike } from '../vatPricing'

/**
 * Booking Summary helpers of the customer payment page (round 5 QA4, N3).
 *
 * Customers never receive the professional-side quote amounts
 * (`quoteVersions[].totalAmount`, `pricingLines[].price`), so the quote total
 * comes from the customer totals recorded on the quotation version: the same
 * figure the quotation email and the booking page show, VAT included.
 */
export function paymentSummaryQuoteTotals(
  version: (VatQuoteVersionLike & { customerTotals?: unknown }) | null | undefined,
  mapNetAmount?: (netAmount: number) => number,
): VatPricingTotals | null {
  if (!version) return null
  const recorded = recordedQuotationPricing(version as unknown as QuotationVersionDto)?.totals
  if (recorded) {
    return { netAmount: recorded.netAmount as number, vatAmount: recorded.vatAmount as number, total: recorded.total as number }
  }
  // Viewers that do receive the professional amounts (older payloads): the
  // VAT split of the version's lines, mapped to customer prices.
  const total = Number(version.totalAmount)
  if (!Number.isFinite(total) || total <= 0) return null
  return calculateQuoteVersionVatTotals(version, mapNetAmount)
}

type ProfessionalLike = {
  _id?: unknown
  name?: string | null
  username?: string | null
  businessInfo?: { companyName?: string | null } | null
} | string | null | undefined

/** Username first, like chat; then company name, then name. */
export function professionalDisplayName(professional: ProfessionalLike): string | null {
  if (!professional || typeof professional !== 'object') return null
  return professional.username || professional.businessInfo?.companyName || professional.name || null
}

const refId = (value: unknown): string | null => {
  if (!value) return null
  if (typeof value === 'string') return value
  if (typeof value === 'object' && '_id' in (value as Record<string, unknown>)) {
    const id = (value as { _id?: unknown })._id
    return id == null ? null : String(id)
  }
  return null
}

/**
 * The payment page replaces its booking with the one a schedule or
 * payment-intent response returns. A response whose participants are not
 * populated (a bare id) must not erase the populated professional or project
 * the page already shows for the same booking.
 */
export function mergePaymentPageBooking<T extends { _id?: unknown; professional?: unknown; project?: unknown }>(
  previous: T | null | undefined,
  next: T | null | undefined,
): T | null {
  if (!next) return previous ?? null
  if (!previous || (previous._id && next._id && String(previous._id) !== String(next._id))) return next
  const merged = { ...next }
  for (const key of ['professional', 'project'] as const) {
    const before = previous[key]
    const after = next[key]
    const afterPopulated = Boolean(after) && typeof after === 'object'
    const beforePopulated = Boolean(before) && typeof before === 'object'
    if (!afterPopulated && beforePopulated && (!after || refId(after) === refId(before))) {
      merged[key] = before as T[typeof key]
    }
  }
  return merged
}
