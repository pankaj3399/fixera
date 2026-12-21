/**
 * 19E round 5: after Stripe reports a payment as succeeded, the money is
 * taken. The page confirms it with the backend, retries a failed confirm,
 * and never shows the payment form again. The webhook and the booking's
 * payment reconciliation record the payment if every confirm fails.
 */

export const CONFIRM_ATTEMPTS = 3;
export const CONFIRM_RETRY_DELAY_MS = 1500;

type FetchLike = (
  input: string,
  init: { method: string; headers: Record<string, string>; credentials: 'include'; body: string }
) => Promise<{ json(): Promise<unknown> }>;

export type ConfirmPaymentOutcome =
  | { kind: 'confirmed' }
  /** Not confirmed from the page; the success page re-checks the payment. */
  | { kind: 'recording' }
  /** The slot was taken while paying. The payment was refunded and no booking exists. */
  | { kind: 'slot_unavailable'; data: unknown };

type ConfirmResponse = { success?: boolean; error?: { code?: string } } | null;

export async function confirmCapturedPayment(args: {
  apiUrl: string;
  bookingId: string;
  paymentIntentId: string;
  fetch: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  retryDelayMs?: number;
  onError?: (err: unknown) => void;
}): Promise<ConfirmPaymentOutcome> {
  const attempts = args.attempts ?? CONFIRM_ATTEMPTS;
  const retryDelayMs = args.retryDelayMs ?? CONFIRM_RETRY_DELAY_MS;
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // Called unbound: browsers throw "Illegal invocation" when window.fetch
  // runs with `this` set to another object, as in `args.fetch(...)`.
  const fetchConfirm = args.fetch;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchConfirm(`${args.apiUrl}/api/stripe/payment/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ bookingId: args.bookingId, paymentIntentId: args.paymentIntentId }),
      });
      const data = (await response.json().catch(() => null)) as ConfirmResponse;
      if (data?.success) return { kind: 'confirmed' };
      if (data?.error?.code === 'SLOT_UNAVAILABLE') return { kind: 'slot_unavailable', data };
      // Stripe will not change this intent any more: retrying cannot help.
      if (data?.error?.code === 'payment_intent_unexpected_state') return { kind: 'recording' };
    } catch (err) {
      args.onError?.(err);
    }
    if (attempt < attempts) await sleep(retryDelayMs * attempt);
  }
  return { kind: 'recording' };
}

/** Where the page goes once Stripe succeeded and the confirm call ended. */
export function paymentSuccessHref(bookingId: string, outcome: 'confirmed' | 'recording'): string {
  return `/bookings/${bookingId}/payment/success${outcome === 'confirmed' ? '' : '?recording=1'}`;
}

export type PaymentPanel = 'already_paid' | 'received' | 'form' | 'other';

/**
 * Which panel the payment section shows. Once Stripe succeeded
 * (paymentCaptured) the "payment received" panel wins over the form, even
 * if a client secret is still set.
 */
export function paymentPanel(state: {
  paymentStatus?: string | null;
  paymentCaptured: boolean;
  clientSecret: string;
}): PaymentPanel {
  if (state.paymentStatus === 'authorized' || state.paymentStatus === 'completed') return 'already_paid';
  if (state.paymentCaptured) return 'received';
  if (state.clientSecret) return 'form';
  return 'other';
}

/** A page-level error is shown next to the form, never over the received panel. */
export function showPaymentFormError(state: { error: string; clientSecret: string; paymentCaptured: boolean }): boolean {
  return Boolean(state.error && state.clientSecret && !state.paymentCaptured);
}

/**
 * The "back to schedule" step is offered only before any money is taken:
 * never once Stripe succeeded, while confirming, or after a paid milestone.
 * Never when the accepted quotation set the start date (offline renovation
 * planning): there is no date to pick.
 */
export function canReturnToSchedule(state: {
  isCheckout: boolean;
  paymentCaptured: boolean;
  confirming: boolean;
  bookingStatus?: string | null;
  milestonePayments?: ReadonlyArray<{ status?: string }> | null;
  startDateSetByQuote?: boolean;
}): boolean {
  if (state.isCheckout || state.paymentCaptured || state.confirming || state.startDateSetByQuote) return false;
  if (!['quote_accepted', 'payment_pending'].includes(state.bookingStatus || '')) return false;
  return !state.milestonePayments?.some((milestone) => milestone.status === 'paid');
}
