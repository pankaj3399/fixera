/**
 * Payment success page decisions. While the payment is still being recorded
 * (?recording=1) the customer stays on the page with its notice, and the
 * post-booking questions open from "View booking" instead.
 */

/** A booking payment the backend has recorded as paid. */
export const isRecordedPaymentStatus = (status: unknown): boolean =>
  ['authorized', 'completed', 'partially_refunded'].includes(String(status));

/** True when the page goes straight to the post-booking questions. */
export function opensQuestionsAtOnce(args: { hasQuestions: boolean; recording: boolean; paymentStatus: unknown }): boolean {
  return args.hasQuestions && (!args.recording || isRecordedPaymentStatus(args.paymentStatus));
}

/**
 * "View booking" target. While recording, or when the booking could not be
 * loaded, the page cannot tell whether questions are due: the booking page
 * opens them only if there are any.
 */
export function viewBookingHref(bookingId: string, state: { questionsPending: boolean; error: boolean; recording: boolean }): string {
  const ask = state.questionsPending || state.error || state.recording;
  return `/bookings/${bookingId}${ask ? '?postBookingQuestions=true' : ''}`;
}
