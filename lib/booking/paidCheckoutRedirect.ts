/**
 * QA1 N1 (round 5): the payment page of a booking or milestone that is
 * already paid said "Redirecting to confirmation page…" but stayed put.
 */

type PaidCheckoutBooking = {
  payment?: { status?: string | null } | null
  milestonePayments?: Array<{ status?: string | null }> | null
} | null | undefined

export const PAID_CHECKOUT_REDIRECT_DELAY_MS = 1500

/** True when the booking's current checkout is paid (nothing to pay here). */
export const isCheckoutAlreadyPaid = (booking: PaidCheckoutBooking): boolean =>
  booking?.payment?.status === 'authorized' || booking?.payment?.status === 'completed'

/**
 * Where an already-paid payment page goes: the confirmation page when every
 * milestone (or the booking) is paid, otherwise the booking page, where the
 * next milestone can be paid once it is due.
 */
export const paidCheckoutRedirect = (bookingId: string, booking: PaidCheckoutBooking): string => {
  const milestones = Array.isArray(booking?.milestonePayments) ? booking!.milestonePayments! : []
  const unpaid = milestones.some((milestone) => milestone?.status !== 'paid')
  const id = encodeURIComponent(bookingId)
  return unpaid ? `/bookings/${id}` : `/bookings/${id}/payment/success`
}

/** The backend answers this when no milestone is due for payment. */
export const isNoMilestoneDue = (data: unknown): boolean => {
  const body = data as { code?: unknown; error?: { code?: unknown } } | null | undefined
  return body?.code === 'NO_MILESTONE_DUE' || body?.error?.code === 'NO_MILESTONE_DUE'
}
