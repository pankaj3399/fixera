import type { CalendarEventType } from '@/components/calendar/WeeklyAvailabilityCalendar';

/**
 * Booking status -> personal-availability calendar colour code.
 *
 * - `booking` (existing sky/blue) means pending bookings: scheduled work that
 *   has not started yet.
 * - `booking-active` (indigo, coherent with the blue family) means work in
 *   progress, including professional-completed work awaiting approval.
 * - `booking-completed` (emerald) is the dedicated completed-booking colour.
 * - `null` means the booking is not shown on the calendar at all
 *   (cancelled, refunded, rejected quotes).
 *
 * Exception (FT3 #5): a started booking cancelled by a partial refund keeps
 * its already-worked past days blocked. Those retained days are finished work
 * and render in the completed colour instead of being hidden.
 */
export type BookingCalendarEventType = 'booking' | 'booking-active' | 'booking-completed';

const ACTIVE_STATUSES = new Set(['in_progress', 'professional_completed']);
const COMPLETED_STATUSES = new Set(['completed']);
const HIDDEN_STATUSES = new Set(['cancelled', 'refunded', 'quote_rejected']);

export type BookingCalendarEventOptions = {
  /** The range/booking is the retained past portion of a partial refund. */
  retainedAfterRefund?: boolean | null;
};

/**
 * True for a booking (as returned by the bookings API) that was cancelled by a
 * partial refund after work started and therefore kept its past planned days.
 */
export const isRetainedPartialRefundBooking = (booking?: {
  status?: string | null;
  refundPreservesPastPlanning?: boolean | null;
  payment?: { status?: string | null } | null;
} | null): boolean =>
  booking?.status === 'cancelled'
  && booking?.refundPreservesPastPlanning === true
  && booking?.payment?.status === 'partially_refunded';

export const bookingCalendarEventType = (
  status?: string | null,
  options: BookingCalendarEventOptions = {},
): BookingCalendarEventType | null => {
  if (status === 'cancelled' && options.retainedAfterRefund === true) return 'booking-completed';
  if (!status) return 'booking';
  if (HIDDEN_STATUSES.has(status)) return null;
  if (COMPLETED_STATUSES.has(status)) return 'booking-completed';
  if (ACTIVE_STATUSES.has(status)) return 'booking-active';
  return 'booking';
};

type AttendeeRef = string | { _id?: string | null } | null | undefined;

const attendeeId = (value: AttendeeRef): string =>
  String((value && typeof value === 'object' ? value._id : value) || '');

/**
 * Client remark 24B: a person's own calendar shows a booking only when that
 * person attends it, the same rule the backend uses to reserve calendars
 * (bookingCalendarOccupancies / buildBookingBlockedRanges):
 * - with a resource plan, only the people planned on at least one day;
 * - without a plan, only the recorded attendees (`assignedTeamMembers`), so an
 *   hour-mode booking that two employees attend never lands in the
 *   professional's personal calendar;
 * - legacy bookings without any recorded attendee stay on the professional's
 *   calendar.
 */
export const isBookingAttendedBy = (
  booking: {
    assignedTeamMembers?: AttendeeRef[] | null;
    resourcePlan?: Array<{ resourceId?: AttendeeRef; days?: unknown[] | null } | null> | null;
  } | null | undefined,
  userId: string,
): boolean => {
  if (!booking || !userId) return false;
  const plan = Array.isArray(booking.resourcePlan) ? booking.resourcePlan : [];
  const planned = plan.filter((entry) => Array.isArray(entry?.days) && entry!.days!.length > 0);
  if (planned.length > 0) return planned.some((entry) => attendeeId(entry?.resourceId) === userId);
  const attendees = Array.isArray(booking.assignedTeamMembers) ? booking.assignedTeamMembers.map(attendeeId).filter(Boolean) : [];
  if (attendees.length === 0) return true;
  return attendees.includes(userId);
};
