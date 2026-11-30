/**
 * Checkout points panel (payment page). A failed wallet read shows the message
 * and Retry even when the balance never loaded (the first read failed): the
 * panel used to require a loaded, enabled balance first, which hid Retry and
 * left the customer stuck until a page reload. Only the redemption controls
 * need a loaded, enabled, current balance.
 */
export type CheckoutWalletBalance = { points: number; isEnabled: boolean; minRedemptionPoints: number; conversionRate: number }

/** The balance the redemption controls may use, or null (failed, not loaded or disabled). */
export function redeemableWalletBalance(failed: boolean, balance: CheckoutWalletBalance | null): CheckoutWalletBalance | null {
  return !failed && balance?.isEnabled ? balance : null
}

export function showCheckoutWalletPanel(failed: boolean, balance: CheckoutWalletBalance | null, redeemedPoints: number): boolean {
  if (failed) return true
  const usable = redeemableWalletBalance(failed, balance)
  return usable !== null && (redeemedPoints > 0 || usable.points >= usable.minRedemptionPoints)
}
