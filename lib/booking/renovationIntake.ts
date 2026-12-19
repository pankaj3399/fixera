/**
 * Renovation RFQ intake meeting (Notion "Renovation RFQ" 1b/1c), mirroring
 * the backend (utils/renovationPlanning.ts):
 * - the customer picks the intake slot in the RFQ wizard: "requested";
 * - the professional accepts it ("accepted"), or declines it and goes
 *   straight to a quotation, or rejects the RFQ ("cancelled");
 * - an accepted intake can be cancelled or moved until it starts; once it
 *   has started the professional answers the quotation request.
 */

export type IntakeStatus = 'requested' | 'accepted' | 'cancelled'

export type IntakeRescheduleRequest = {
  status?: 'pending' | 'accepted' | 'declined' | null
  requestedBy?: string | { _id?: string | null } | null
  requestedByRole?: 'customer' | 'professional' | null
  requestedAt?: string | null
  reason?: string | null
  startDate?: string | null
  endDate?: string | null
}

export type IntakeScheduleView = {
  startDate?: string | null
  endDate?: string | null
  bufferEndDate?: string | null
  timeZone?: string | null
  status?: IntakeStatus | null
  acceptedAt?: string | null
  cancelledAt?: string | null
  cancellationKind?: 'declined' | 'cancelled' | 'rejected' | null
  cancellationReason?: string | null
  rescheduleRequest?: IntakeRescheduleRequest | null
} | null | undefined

/**
 * What the booking page shows for the intake:
 * - requested: waiting for the professional's answer;
 * - upcoming: accepted, not started (cancel or move it; no quotation yet);
 * - started: accepted and started (the quotation request is open);
 * - cancelled: declined, cancelled or rejected.
 */
export type IntakeViewState = 'requested' | 'upcoming' | 'started' | 'cancelled'

const RELEASED_BOOKING_STATUSES = new Set(['cancelled', 'refunded'])

/** Intakes planned before statuses existed read as "requested", like the backend. */
export const intakeStatusOf = (intake: IntakeScheduleView): IntakeStatus | null => {
  if (!intake?.startDate) return null
  return intake.status === 'accepted' || intake.status === 'cancelled' ? intake.status : 'requested'
}

export const intakeViewState = (
  booking: { status?: string | null; intakeSchedule?: IntakeScheduleView } | null | undefined,
  now: Date = new Date(),
): IntakeViewState | null => {
  const status = intakeStatusOf(booking?.intakeSchedule)
  if (!status) return null
  if (status === 'cancelled' || RELEASED_BOOKING_STATUSES.has(String(booking?.status || ''))) return 'cancelled'
  if (status === 'requested') return 'requested'
  const start = new Date(booking!.intakeSchedule!.startDate as string | Date)
  return start.getTime() > now.getTime() ? 'upcoming' : 'started'
}

/**
 * A request the professional left unanswered past its time: it can no longer
 * be accepted (backend 409 INTAKE_TIME_PASSED); declining or rejecting still works.
 */
export const intakeRequestTimePassed = (
  booking: { status?: string | null; intakeSchedule?: IntakeScheduleView } | null | undefined,
  now: Date = new Date(),
): boolean =>
  intakeViewState(booking, now) === 'requested'
  && new Date(booking!.intakeSchedule!.startDate as string | Date).getTime() <= now.getTime()

/**
 * True while the professional cannot answer the quotation request of an RFQ
 * (the backend answers 409 INTAKE_PENDING / INTAKE_NOT_STARTED then).
 */
export const intakeBlocksQuotation = (
  booking: { status?: string | null; intakeSchedule?: IntakeScheduleView } | null | undefined,
  now: Date = new Date(),
): boolean => {
  if (booking?.status !== 'rfq') return false
  const state = intakeViewState(booking, now)
  return state === 'requested' || state === 'upcoming'
}

/** The pending request to move the intake, if any. */
export const pendingIntakeReschedule = (intake: IntakeScheduleView): IntakeRescheduleRequest | null =>
  intake?.rescheduleRequest?.status === 'pending' ? intake.rescheduleRequest : null

/** A slot of GET .../intake-slots. */
export type IntakeSlot = { startTime: string; startDate: string; endDate: string }

export type IntakeSlotsResponse = {
  success?: boolean
  hasIntake?: boolean
  mode?: 'hours' | 'days'
  timeZone?: string
  duration?: { value: number; unit: 'hours' | 'days' }
  days?: Array<{ date: string; slots: IntakeSlot[] }>
}

/** What the customer picked: a date (and start time in hours mode) in the professional's zone. */
export type IntakeSlotSelection = {
  date: string
  startTime?: string
  startDate?: string
  endDate?: string
  timeZone?: string
}
