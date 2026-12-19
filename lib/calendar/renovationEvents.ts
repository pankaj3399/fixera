/**
 * Renovation RFQ calendar entries (Notion task "Renovation RFQ"):
 * - the intake (intake duration + intake buffer) is on the intake team's
 *   calendars from the moment the RFQ is submitted, and blocks them until
 *   the RFQ or the intake is cancelled;
 * - the preparation time from the accepted quotation is on the planning
 *   team's calendars once the booking is paid. It never blocks: several
 *   preparations (or a preparation and an execution) may overlap.
 * The backend computes both windows; this only decides who sees what.
 */

type ResourceRef = string | { _id?: string | null } | null | undefined

export type RenovationWindow = {
  startDate?: string | Date | null
  endDate?: string | Date | null
  bufferEndDate?: string | Date | null
  resources?: ResourceRef[] | null
  /** Intake only: a cancelled intake (declined, cancelled, rejected) frees the team. */
  status?: string | null
} | null | undefined

export type RenovationCalendarBooking = {
  _id: string
  status?: string | null
  intakeSchedule?: RenovationWindow
  preparationSchedule?: RenovationWindow
}

export type RenovationCalendarEntry = {
  kind: 'intake' | 'intake-buffer' | 'preparation'
  start: Date
  end: Date
}

/** Statuses reached only after the customer paid (mirrors the backend PAID_BOOKING_STATUSES). */
const PAID_STATUSES = new Set(['booked', 'rescheduling_requested', 'in_progress', 'professional_completed', 'completed'])
const INTAKE_RELEASED_STATUSES = new Set(['cancelled', 'refunded'])

const refId = (value: ResourceRef): string =>
  String((value && typeof value === 'object' ? value._id : value) || '')

const toDate = (value?: string | Date | null): Date | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const includesUser = (window: RenovationWindow, userId: string): boolean =>
  Boolean(userId) && Array.isArray(window?.resources) && window!.resources!.some((entry) => refId(entry) === userId)

export const renovationCalendarEntries = (
  booking: RenovationCalendarBooking | null | undefined,
  userId: string,
): RenovationCalendarEntry[] => {
  if (!booking) return []
  const entries: RenovationCalendarEntry[] = []
  const status = String(booking.status || '')

  const intake = booking.intakeSchedule
  if (!INTAKE_RELEASED_STATUSES.has(status) && intake?.status !== 'cancelled' && includesUser(intake, userId)) {
    const start = toDate(intake?.startDate)
    const end = toDate(intake?.endDate)
    if (start && end && end > start) {
      entries.push({ kind: 'intake', start, end })
      const bufferEnd = toDate(intake?.bufferEndDate)
      if (bufferEnd && bufferEnd > end) entries.push({ kind: 'intake-buffer', start: end, end: bufferEnd })
    }
  }

  const preparation = booking.preparationSchedule
  if (PAID_STATUSES.has(status) && includesUser(preparation, userId)) {
    const start = toDate(preparation?.startDate)
    const end = toDate(preparation?.endDate)
    if (start && end && end > start) entries.push({ kind: 'preparation', start, end })
  }

  return entries
}

/**
 * Booking detail label for the planned intake, in the zone it was planned in:
 * "5 Jan 2027, 08:00 - 10:00 (Europe/Brussels)". Null without an intake.
 */
export const formatIntakeWindow = (
  intake: { startDate?: string | Date | null; endDate?: string | Date | null; timeZone?: string | null } | null | undefined,
  locale: string,
): string | null => {
  const start = toDate(intake?.startDate)
  const end = toDate(intake?.endDate)
  if (!start || !end) return null
  let timeZone = intake?.timeZone || 'Europe/Brussels'
  try {
    new Intl.DateTimeFormat(locale, { timeZone })
  } catch {
    timeZone = 'Europe/Brussels'
  }
  const day = new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'short', year: 'numeric' })
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const sameDay = day.format(start) === day.format(end)
  const range = sameDay
    ? `${day.format(start)}, ${time.format(start)} - ${time.format(end)}`
    : `${day.format(start)}, ${time.format(start)} - ${day.format(end)}, ${time.format(end)}`
  return `${range} (${timeZone})`
}
