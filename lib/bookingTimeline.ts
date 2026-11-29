/**
 * Project timeline helpers (client task 22c).
 *
 * The timeline shows execution time only: duration and bounds derive from
 * `scheduledExecutionEndDate` (and `scheduleSnapshot.executionDuration` when
 * available) — never from `scheduledBufferEndDate`. Buffer dates may be
 * displayed separately but must not extend the timeline.
 */

import { isAfter, isBefore, parseISO } from 'date-fns'

export interface TimelineScheduleLike {
  scheduledStartDate?: string | null
  scheduledExecutionEndDate?: string | null
  scheduledBufferStartDate?: string | null
  scheduledBufferEndDate?: string | null
  scheduledStartTime?: string | null
  scheduledEndTime?: string | null
}

export interface TimelineBookingLike {
  scheduledStartDate?: string | null
  scheduledExecutionEndDate?: string | null
  scheduledBufferStartDate?: string | null
  scheduledBufferEndDate?: string | null
  scheduledStartTime?: string | null
  scheduledEndTime?: string | null
  createdAt?: string | null
  status?: string | null
  rfqData?: {
    preferredStartDate?: string | null
  } | null
  selectedSubprojectIndex?: number | null
  project?: {
    timeMode?: string | null
    executionDuration?: { value?: number; unit?: string | null } | null
    subprojects?: Array<{
      executionDuration?: { value?: number; unit?: string | null } | null
    } | null> | null
  } | null
  scheduleSnapshot?: {
    executionDuration?: { value?: number; unit?: string | null } | null
  } | null
  rescheduleRequest?: {
    status?: string | null
    proposedSchedule?: TimelineScheduleLike | null
  } | null
  /** Per-resource planned execution days (UTC-midnight calendar days). */
  resourcePlan?: Array<{ days?: Array<string | Date> | null } | null> | null
}

export const toTimelineDate = (value?: string | null): Date | null => {
  if (!value) return null
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseISO(value) : new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const normUnit = (unit?: string | null): 'hours' | 'days' | null => {
  if (unit === 'hours' || unit === 'days') return unit
  return null
}

export function resolveTimelineExecutionUnit(booking?: TimelineBookingLike | null): 'hours' | 'days' | null {
  // Recorded booking-time snapshot wins over live project data; both win
  // over the coarse project time mode. A project edited after booking must
  // not flip the timeline day/hour mode while the panels stay put.
  const snapshotUnit = normUnit(booking?.scheduleSnapshot?.executionDuration?.unit)
  if (snapshotUnit) return snapshotUnit
  const project = booking?.project
  const subprojects = project?.subprojects
  const selectedIndex = booking?.selectedSubprojectIndex
  if (subprojects && subprojects.length > 0) {
    const sub =
      typeof selectedIndex === 'number'
        ? subprojects[selectedIndex]
        : subprojects.length === 1
          ? subprojects[0]
          : undefined
    const unit = normUnit(sub?.executionDuration?.unit)
    if (unit) return unit
  }
  const projectUnit = normUnit(project?.executionDuration?.unit)
  if (projectUnit) return projectUnit
  const timeMode = project?.timeMode
  if (timeMode === 'hours' || timeMode === 'days') return timeMode
  return null
}

/** Days mode (the only mode that must never show times). */
export function resolveTimelineIsDaysMode(booking?: TimelineBookingLike | null): boolean {
  const unit = resolveTimelineExecutionUnit(booking)
  if (unit) return unit === 'days'
  return booking?.project?.timeMode === 'days'
}

/**
 * A recorded wall-time pair (start AND end) is only ever written by the
 * schedule engine's hour-mode window, so it is positive evidence of hour mode
 * on its own (FT3.2 #23a: unit/m² packages and legacy root time modes left
 * hour bookings without times). Only a recorded days snapshot overrides it.
 */
const hasRecordedWallTimePair = (schedule?: { scheduledStartTime?: string | null; scheduledEndTime?: string | null } | null) =>
  Boolean(schedule?.scheduledStartTime && schedule?.scheduledEndTime)

/** Positive hour mode only. Unknown mode means date-only everywhere. */
export function resolveTimelineHourMode(booking?: TimelineBookingLike | null): boolean {
  if (!booking) return false
  const snapshotUnit = normUnit(booking.scheduleSnapshot?.executionDuration?.unit)
  if (snapshotUnit) return snapshotUnit === 'hours'
  if (hasRecordedWallTimePair(booking)) return true
  const unit = resolveTimelineExecutionUnit(booking)
  if (unit) return unit === 'hours'
  return booking?.project?.timeMode === 'hours'
}

export function getTimelineDisplaySchedule(booking: TimelineBookingLike): TimelineScheduleLike {
  const persistedSchedule: TimelineScheduleLike = {
    scheduledStartDate: booking.scheduledStartDate,
    scheduledExecutionEndDate: booking.scheduledExecutionEndDate,
    scheduledBufferStartDate: booking.scheduledBufferStartDate,
    scheduledBufferEndDate: booking.scheduledBufferEndDate,
    scheduledStartTime: booking.scheduledStartTime,
    scheduledEndTime: booking.scheduledEndTime,
  }

  if (booking.status !== 'rescheduling_requested' || !booking.rescheduleRequest?.proposedSchedule) {
    return persistedSchedule
  }

  const proposed = booking.rescheduleRequest.proposedSchedule
  const changesStart =
    (proposed.scheduledStartDate != null && proposed.scheduledStartDate !== persistedSchedule.scheduledStartDate)
    || (proposed.scheduledStartTime != null && proposed.scheduledStartTime !== persistedSchedule.scheduledStartTime)

  return {
    scheduledStartDate: booking.rescheduleRequest.proposedSchedule.scheduledStartDate ?? persistedSchedule.scheduledStartDate,
    scheduledExecutionEndDate: booking.rescheduleRequest.proposedSchedule.scheduledExecutionEndDate ?? persistedSchedule.scheduledExecutionEndDate,
    scheduledBufferStartDate: booking.rescheduleRequest.proposedSchedule.scheduledBufferStartDate ?? persistedSchedule.scheduledBufferStartDate,
    scheduledBufferEndDate: booking.rescheduleRequest.proposedSchedule.scheduledBufferEndDate ?? persistedSchedule.scheduledBufferEndDate,
    scheduledStartTime: booking.rescheduleRequest.proposedSchedule.scheduledStartTime ?? persistedSchedule.scheduledStartTime,
    scheduledEndTime: proposed.scheduledEndTime ?? (changesStart ? null : persistedSchedule.scheduledEndTime),
  }
}

/**
 * Timeline bounds cover execution only. The buffer end is deliberately
 * ignored here; render it as a separate display when needed.
 */
export function getTimelineBounds(booking: TimelineBookingLike): { start: Date; end: Date } | null {
  const schedule = getTimelineDisplaySchedule(booking)
  const start = toTimelineDate(schedule.scheduledStartDate || booking.rfqData?.preferredStartDate || booking.createdAt)
  if (!start) return null

  let end = toTimelineDate(schedule.scheduledExecutionEndDate) || start

  // FT3.2 #22c: the bar is execution only. A planned (day-mode) booking
  // executes on its planned days, so the last planned day ends the bar even
  // when the stored execution end runs into the buffer.
  const showsPersisted = schedule.scheduledStartDate === booking.scheduledStartDate
  const lastPlanned = showsPersisted ? lastPlannedDay(booking.resourcePlan) : null
  if (lastPlanned && !isAfter(start, lastPlanned) && isAfter(end, lastPlanned)) end = lastPlanned
  // And it never reaches into the buffer window. Hour mode: an execution end
  // exactly at the buffer start is a valid endpoint. Day mode draws whole
  // calendar days, so an end at a (midnight) buffer start still ends the bar
  // the day before.
  const bufferStart = toTimelineDate(schedule.scheduledBufferStartDate)
  const bufferEnd = toTimelineDate(schedule.scheduledBufferEndDate)
  const reachesBuffer = bufferStart
    ? (resolveTimelineIsDaysMode(booking) ? !isBefore(end, bufferStart) : isAfter(end, bufferStart))
    : false
  if (bufferStart && bufferEnd && isAfter(bufferEnd, bufferStart) && isAfter(bufferStart, start) && reachesBuffer) {
    end = new Date(bufferStart.getTime() - 1)
  }

  return {
    start,
    end: isAfter(end, start) ? end : start,
  }
}

/**
 * Last planned calendar day as a local-midnight Date (plan days are stored as
 * UTC-midnight day keys, so read their UTC date parts).
 */
function lastPlannedDay(plan: TimelineBookingLike['resourcePlan']): Date | null {
  if (!Array.isArray(plan)) return null
  let maxKey: string | null = null
  for (const entry of plan) {
    for (const day of entry?.days || []) {
      const parsed = day instanceof Date ? day : new Date(day)
      if (Number.isNaN(parsed.getTime())) continue
      const key = parsed.toISOString().slice(0, 10)
      if (!maxKey || key > maxKey) maxKey = key
    }
  }
  return maxKey ? parseISO(maxKey) : null
}

/**
 * Whether start/end times may be shown for this booking on the timeline:
 * positively hour mode with recorded times present. Day mode and unknown
 * mode stay date-only.
 */
export function resolveTimelineShowTimes(booking?: TimelineBookingLike | null): boolean {
  if (!booking || !resolveTimelineHourMode(booking)) return false
  const schedule = getTimelineDisplaySchedule(booking)
  return Boolean(schedule.scheduledStartTime && schedule.scheduledEndTime)
}
