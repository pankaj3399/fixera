import type { CalendarEvent } from '@/components/calendar/WeeklyAvailabilityCalendar'

/**
 * Company closures (FT3.2 #21) as read-only calendar events, shared by every
 * calendar that shows them: the professional's own calendar, the employee's
 * own calendar and the professional's view of each employee.
 *
 * A closure is either a range (`companyBlockedRanges`, real instants picked in
 * the professional's datetime inputs) or a whole calendar day
 * (`companyBlockedDates`, legacy rows and API-created closures). Calendar days
 * arrive as `YYYY-MM-DD` or as the API's ISO midnight (`...T00:00:00.000Z`);
 * both mean the whole local day. A range whose start and end are both such a
 * calendar day covers those whole days inclusively, so a one-day closure
 * stored midnight-to-midnight is not dropped as an empty range.
 */
export type CompanyClosureRange = {
  startDate: string | Date
  endDate: string | Date
  reason?: string | null
  isHoliday?: boolean | null
}

export type CompanyClosureDate = {
  date: string | Date
  reason?: string | null
  isHoliday?: boolean | null
}

const CALENDAR_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00(?::00(?:\.0+)?)?(?:Z|[+-]00:?00)?)?$/

const asString = (value: string | Date | null | undefined): string | null => {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  return String(value).trim() || null
}

/** Local whole-day boundary for a calendar-day value; null for a real instant. */
const calendarDay = (value: string, isEnd: boolean): Date | null => {
  const match = CALENDAR_DAY_RE.exec(value)
  if (!match) return null
  const [, year, month, day] = match
  return isEnd
    ? new Date(Number(year), Number(month) - 1, Number(day), 23, 59, 59, 999)
    : new Date(Number(year), Number(month) - 1, Number(day), 0, 0, 0, 0)
}

export const closureStart = (value: string | Date | null | undefined): Date | null => {
  const raw = asString(value)
  if (!raw) return null
  const date = calendarDay(raw, false) ?? new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

export const closureEnd = (value: string | Date | null | undefined): Date | null => {
  const raw = asString(value)
  if (!raw) return null
  const date = calendarDay(raw, true) ?? new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

export function companyClosureEvents({
  ranges,
  dates,
  holidayTitle,
  closureTitle,
}: {
  ranges?: CompanyClosureRange[] | null
  dates?: CompanyClosureDate[] | null
  holidayTitle: string
  closureTitle: string
}): CalendarEvent[] {
  const events: CalendarEvent[] = []
  ;(ranges || []).forEach((range, index) => {
    const start = closureStart(range?.startDate)
    const end = closureEnd(range?.endDate)
    if (!start || !end || end <= start) return
    events.push({
      id: `company-${index}`,
      type: 'company',
      title: range.isHoliday ? holidayTitle : closureTitle,
      start,
      end,
      meta: { note: range.reason || undefined },
      readOnly: true,
    })
  })
  ;(dates || []).forEach((item, index) => {
    const raw = asString(item?.date)
    if (!raw) return
    // A closure date is always a whole (local) calendar day: a date-only or
    // ISO-midnight value names the day itself, a real instant (a local
    // midnight saved as UTC) names the local day it falls on.
    const start = closureStart(raw)
    if (!start) return
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setHours(23, 59, 59, 999)
    events.push({
      id: `company-date-${index}`,
      type: 'company',
      title: item.isHoliday ? holidayTitle : closureTitle,
      start,
      end,
      meta: { note: item.reason || undefined },
      readOnly: true,
    })
  })
  return events
}
