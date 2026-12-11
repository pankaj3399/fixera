/**
 * Round 6: Refund and VAT figures and milestone grouping for the admin
 * payment oversight list.
 *
 * Backend fields are preferred when the response carries them; otherwise the
 * figures come from the row itself. The professional's VAT (on the payout /
 * self-bill) is not on the payment row, so the VAT difference shows only when
 * the backend sends it.
 */

import { transferAmountFromMinorUnits } from "@/lib/bookingDetails"

export interface OversightRefund {
  amount: number
  vatAmount?: number | null
  kind?: "booking" | "extra_cost" | string | null
  status?: string | null
}

export interface OversightPaymentFields {
  _id?: string
  booking?: { _id?: string } | null
  bookingNumber?: string
  milestoneIndex?: number | null
  milestoneTitle?: string | null
  vatAmount?: number | null
  extraCostVatAmount?: number | null
  refunds?: OversightRefund[]
  /**
   * Backend (round 6): a paid milestone without a Payment row of its own,
   * listed from the booking's ledger. Its `_id` is not a payment id, so it
   * has no payment actions.
   */
  ledgerOnly?: boolean
  currency?: string | null
  transferCurrency?: string | null
  /**
   * Backend (round 6): part of the payout funded from the platform balance
   * (when the payout is more than what is left of the charge), in minor
   * units of the transfer currency, as sent to Stripe.
   */
  balanceTopUpAmount?: number | null
  /** Backend (round 6): customer cash refunded on this row, incl. VAT. */
  refundedTotal?: number | null
  /** Backend (round 6): VAT part of `refundedTotal`. */
  refundedVatAmount?: number | null
  /** Backend (round 6): VAT the customer paid and kept paid (charged minus refunded VAT). */
  customerVatAmount?: number | null
  /** Backend (round 6): VAT on the professional's payout (self-bill). */
  professionalVatAmount?: number | null
  /** Backend (round 6): customer VAT minus professional VAT. */
  vatDifference?: number | null
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

/** Platform-funded part of the payout in major units; null when there is none. */
export function platformTopUp(p: OversightPaymentFields): { amount: number; currency: string } | null {
  const currency = p.transferCurrency || p.currency || "EUR"
  const amount = transferAmountFromMinorUnits(p.balanceTopUpAmount, currency)
  return amount != null && amount > 0 ? { amount, currency: currency.toUpperCase() } : null
}

/** A refund that returned money: legacy rows have no status and count. */
const isCashRefund = (refund: OversightRefund) => !refund.status || refund.status === "succeeded"

export interface RefundSummary {
  /** Cash refunded to the customer, incl. VAT. */
  total: number
  /** VAT part, null when a refund has no recorded split. */
  vat: number | null
  count: number
}

export function refundSummary(p: OversightPaymentFields): RefundSummary | null {
  const cash = (p.refunds || []).filter((refund) => isCashRefund(refund) && Number(refund.amount) > 0)
  if (p.refundedTotal != null) {
    if (p.refundedTotal <= 0 && cash.length === 0) return null
    return { total: p.refundedTotal, vat: p.refundedVatAmount ?? null, count: cash.length }
  }
  if (cash.length === 0) return null
  const vatParts = cash.map((refund) => refund.vatAmount)
  return {
    total: roundMoney(cash.reduce((sum, refund) => sum + Number(refund.amount), 0)),
    vat: vatParts.some((value) => value == null) ? null : roundMoney(vatParts.reduce<number>((sum, value) => sum + Number(value), 0)),
    count: cash.length,
  }
}

export interface VatSummary {
  customer: number | null
  professional: number | null
  /** Customer VAT minus professional VAT; null while the professional VAT is unknown. */
  difference: number | null
}

export function vatSummary(p: OversightPaymentFields): VatSummary {
  // Fallback as on the backend: charged VAT minus the VAT of the cash refunds (unknown split: charged VAT).
  const refundedVat = refundSummary(p)?.vat ?? 0
  const customer = p.customerVatAmount
    ?? (p.vatAmount != null ? roundMoney(Math.max(0, p.vatAmount + (p.extraCostVatAmount ?? 0) - refundedVat)) : null)
  const professional = p.professionalVatAmount ?? null
  const difference = p.vatDifference
    ?? (customer != null && professional != null ? roundMoney(customer - professional) : null)
  return { customer, professional, difference }
}

const bookingKey = (p: OversightPaymentFields) => p.booking?._id || p.bookingNumber || null

/**
 * Rows of one booking side by side, milestones in order. The first row of a
 * booking keeps its place in the list (newest first), so a milestone booking
 * shows every milestone on the page together instead of scattered by date.
 */
export function groupMilestoneRows<T extends OversightPaymentFields>(payments: ReadonlyArray<T>): T[] {
  const groups = new Map<string, T[]>()
  const order: Array<string | T> = []
  for (const payment of payments) {
    const key = bookingKey(payment)
    if (!key) {
      order.push(payment)
      continue
    }
    if (!groups.has(key)) {
      groups.set(key, [])
      order.push(key)
    }
    groups.get(key)!.push(payment)
  }
  const milestoneRank = (p: T) => (p.milestoneIndex == null ? -1 : p.milestoneIndex)
  return order.flatMap((entry) =>
    typeof entry === "string"
      ? [...groups.get(entry)!].sort((a, b) => milestoneRank(a) - milestoneRank(b))
      : [entry]
  )
}

/** "Milestone 2: Tiling" (1-based), or null for a whole-booking payment. */
export function milestoneLabel(p: OversightPaymentFields): string | null {
  if (p.milestoneIndex == null) return null
  const title = p.milestoneTitle?.trim()
  return `Milestone ${p.milestoneIndex + 1}${title ? `: ${title}` : ""}`
}
