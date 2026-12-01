'use client'

import { useMemo, useState, useRef, useCallback, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useErrorMessage } from "@/lib/i18n/useErrorMessage"
import { differenceInCalendarDays, eachDayOfInterval, format, isAfter, isBefore, startOfDay, isSameDay } from "date-fns"
import type { Locale as DateFnsLocale } from "date-fns"
import { formatInTimeZone } from "date-fns-tz"
import {
  getTimelineBounds,
  getTimelineDisplaySchedule,
  resolveTimelineIsDaysMode,
  resolveTimelineShowTimes,
  toTimelineDate,
} from "@/lib/bookingTimeline"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import AvailabilityDatePicker from "@/components/booking/AvailabilityDatePicker"
import PlanningDialog from "@/components/dashboard/PlanningDialog"
import { RESCHEDULE_REASONS } from "@/lib/constants/rescheduleReasons"
import { getAuthToken } from "@/lib/utils"
import { useCurrency } from "@/contexts/CurrencyContext"
import { useFormatLocale } from "@/lib/i18n/useFormatLocale"
import { getBookingStatusMeta, getBookingTitle, type BookingStatus } from "@/lib/dashboardBookingHelpers"
import { Calendar, CalendarRange, CheckCheck, CreditCard, Loader2, Play, RefreshCw, XCircle } from "lucide-react"

type ViewerRole = "customer" | "professional"

type ScheduleSnapshot = {
  scheduledStartDate?: string
  scheduledExecutionEndDate?: string
  scheduledBufferStartDate?: string
  scheduledBufferEndDate?: string
  scheduledStartTime?: string
  scheduledEndTime?: string
}

export interface TimelineBooking {
  _id: string
  bookingType: "professional" | "project"
  status: BookingStatus
  createdAt?: string
  bookingNumber?: string
  rfqData?: {
    serviceType?: string
    description?: string
    preferredStartDate?: string
    totalAmount?: number
    budget?: { min?: number; max?: number; currency?: string }
  }
  scheduledStartDate?: string
  scheduledExecutionEndDate?: string
  scheduledBufferStartDate?: string
  scheduledBufferEndDate?: string
  scheduledStartTime?: string
  scheduledEndTime?: string
  scheduleTimeZone?: string
  payment?: {
    status?: string
    currency?: string
    amount?: number
  }
  location?: {
    address?: string
    city?: string
    country?: string
  }
  customer?: {
    _id?: string
    name?: string
  }
  professional?: {
    _id: string
    name?: string
    username?: string
    businessInfo?: {
      companyName?: string
    }
  }
  selectedSubprojectIndex?: number
  project?: {
    _id: string
    title?: string
    category?: string
    service?: string
    timeMode?: 'hours' | 'days' | 'mixed'
    executionDuration?: { value?: number; unit?: 'hours' | 'days' }
    subprojects?: Array<{
      executionDuration?: { value?: number; unit?: 'hours' | 'days' }
    }>
  }
  milestonePayments?: Array<{
    title?: string
    status?: string
    workStatus?: string
    amount?: number
    dueCondition?: 'on_start' | 'on_milestone_start' | 'on_milestone_completion' | 'custom_date'
    customDueDate?: string | Date
  }>
  scheduleSnapshot?: {
    executionDuration?: { value?: number; unit?: 'hours' | 'days' }
  }
  resourcePlan?: Array<{ resourceId?: unknown; days?: Array<string | Date> | null }>
  extraCostTotal?: number
  extraCostStatus?: "pending" | "confirmed" | "disputed"
  rescheduleRequest?: {
    status?: "pending" | "accepted" | "declined"
    reason?: string
    note?: string
    proposedSchedule?: ScheduleSnapshot
    previousSchedule?: ScheduleSnapshot
  }
  pricingSnapshot?: {
    totalAmount?: number
  }
}

interface BookingTimelineBoardProps {
  bookings: TimelineBooking[]
  viewerRole: ViewerRole
  title?: string
  description?: string
  emptyLabel?: string
  onBookingUpdated?: () => void | Promise<void>
}

const ACTIVE_TIMELINE_STATUSES = new Set<BookingStatus>([
  "booked",
  "rescheduling_requested",
  "in_progress",
  "professional_completed",
  "dispute",
])

const RESCHEDULE_REASON_KEYS = {
  "Weather delay": "timeline.rescheduleReasons.weatherDelay",
  "Resource availability": "timeline.rescheduleReasons.resourceAvailability",
  "Material delivery issues": "timeline.rescheduleReasons.materialDeliveryIssues",
  "Crew unavailable": "timeline.rescheduleReasons.crewUnavailable",
  "Customer request": "timeline.rescheduleReasons.customerRequest",
  "Other": "timeline.rescheduleReasons.other",
} as const

type RescheduleReasonValue = keyof typeof RESCHEDULE_REASON_KEYS

const VISIBLE_DAYS = 60
const MAX_SPAN_DAYS = 365
const DAY_WIDTH = 40
const ROW_LABEL_WIDTH = 200

// Days-mode detection lives in @/lib/bookingTimeline so bounds, tooltips and
// rows share one rule (task 22c/23a).
const resolveIsDaysMode = resolveTimelineIsDaysMode

const BAR_META: Record<string, {
  labelKey:
    | "timeline.bar.booked"
    | "timeline.bar.rescheduling_requested"
    | "timeline.bar.in_progress"
    | "timeline.bar.dispute"
  className: string
}> = {
  booked: {
    labelKey: "timeline.bar.booked",
    className: "bg-red-500/90 border border-red-600/80 text-white",
  },
  rescheduling_requested: {
    labelKey: "timeline.bar.rescheduling_requested",
    className: "bg-sky-500/90 border border-sky-600/80 text-white",
  },
  in_progress: {
    labelKey: "timeline.bar.in_progress",
    className: "bg-emerald-500/90 border border-emerald-600/80 text-white",
  },
  dispute: {
    labelKey: "timeline.bar.dispute",
    className: "bg-rose-600/90 border border-rose-700/80 text-white",
  },
}

const getTimelineBarKey = (status: BookingStatus) => {
  if (status === "quote_accepted" || status === "payment_pending") return "awaiting_payment"
  if (status === "professional_completed") return "in_progress"
  if (status === "booked") return "booked"
  if (status === "rescheduling_requested") return "rescheduling_requested"
  if (status === "in_progress") return "in_progress"
  if (status === "dispute") return "dispute"
  return "booked"
}

const formatDateLabel = (value: string | Date | null | undefined, fallback: string, locale: DateFnsLocale, timeZone?: string) => {
  if (!value) return fallback
  const parsed = value instanceof Date ? value : toTimelineDate(value)
  if (!parsed) return fallback
  // Calendar dates already name their day; only instants need zone conversion.
  if (timeZone && !(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))) {
    try { return formatInTimeZone(parsed, timeZone, "dd MMM yyyy", { locale }) } catch { /* Legacy invalid zone: preserve the date fallback. */ }
  }
  return format(parsed, "dd MMM yyyy", { locale })
}

const hasPayableMilestone = (milestones: TimelineBooking["milestonePayments"]): boolean => {
  if (!Array.isArray(milestones) || milestones.length === 0) return false
  for (let i = 0; i < milestones.length; i++) {
    const ms = milestones[i]
    if (ms.status === "paid") continue
    const prevAllPaid = milestones.slice(0, i).every((m) => m.status === "paid")
    if (!prevAllPaid) return false
    const dueCondition = ms.dueCondition
    const workStatus = ms.workStatus || "pending"
    if (dueCondition === "on_start") return true
    if (dueCondition === "on_milestone_start") {
      if (workStatus === "in_progress" || workStatus === "completed") return true
      return false
    }
    if (dueCondition === "on_milestone_completion") {
      if (workStatus === "completed") return true
      return false
    }
    if (dueCondition === "custom_date") {
      if (ms.customDueDate && new Date(ms.customDueDate) <= new Date()) return true
      return false
    }
    return true
  }
  return false
}

const hasOutstandingMilestones = (milestones: TimelineBooking["milestonePayments"]): boolean => {
  if (!Array.isArray(milestones) || milestones.length === 0) return false
  return milestones.some((m) => m.status !== "paid")
}

const getDisplaySchedule = getTimelineDisplaySchedule

const getBookingPrice = (
  booking: TimelineBooking,
  formatAmount: (amount: number, currency?: string | null) => string,
): string | null => {
  const amount =
    booking.pricingSnapshot?.totalAmount
    ?? booking.rfqData?.totalAmount
    ?? booking.payment?.amount
  if (amount == null) return null
  const currency = booking.rfqData?.budget?.currency || booking.payment?.currency || "EUR"
  return formatAmount(amount, currency)
}

async function parseResponse(response: Response) {
  const contentType = response.headers.get("content-type") || ""
  if (contentType.includes("application/json")) {
    try {
      return await response.json()
    } catch {
      return null
    }
  }
  return null
}

export default function BookingTimelineBoard({
  bookings,
  viewerRole,
  title,
  description,
  emptyLabel,
  onBookingUpdated,
}: BookingTimelineBoardProps) {
  const t = useTranslations("dashboardWidgets")
  const getErrorText = useErrorMessage()
  const { dateFns } = useFormatLocale()
  const { formatMoney } = useCurrency()
  const resolvedTitle = title ?? t("timeline.title")
  const resolvedDescription = description ?? t("timeline.description")
  const resolvedEmptyLabel = emptyLabel ?? t("timeline.empty")
  const router = useRouter()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [activeBooking, setActiveBooking] = useState<TimelineBooking | null>(null)
  const [dialogMode, setDialogMode] = useState<"cancel" | "reschedule" | null>(null)
  const [planningBookingId, setPlanningBookingId] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submittingBookingId, setSubmittingBookingId] = useState<string | null>(null)
  const [isNavigating, startNavigation] = useTransition()
  const [cancelReason, setCancelReason] = useState("")
  const [rescheduleDate, setRescheduleDate] = useState("")
  const [rescheduleTime, setRescheduleTime] = useState("")
  const [rescheduleReason, setRescheduleReason] = useState("")
  const [rescheduleDescription, setRescheduleDescription] = useState("")

  const today = startOfDay(new Date())

  const rescheduleReasonLabel = (value: string) => {
    const key = RESCHEDULE_REASON_KEYS[value as RescheduleReasonValue]
    return key ? t(key) : value
  }

  const timelineBookings = useMemo(() => {
    return bookings
      .filter((booking) => ACTIVE_TIMELINE_STATUSES.has(booking.status))
      .map((booking) => {
        const bounds = getTimelineBounds(booking)
        return bounds ? { booking, bounds } : null
      })
      .filter((entry): entry is { booking: TimelineBooking; bounds: { start: Date; end: Date } } => !!entry)
      .sort((a, b) => a.bounds.start.getTime() - b.bounds.start.getTime())
  }, [bookings])

  const { rangeStart, rangeEnd, days } = useMemo(() => {
    if (timelineBookings.length === 0) {
      const s = today
      const daysArr = eachDayOfInterval({ start: s, end: new Date(s.getTime() + (VISIBLE_DAYS - 1) * 86400000) })
      return { rangeStart: s, rangeEnd: daysArr[daysArr.length - 1], days: daysArr }
    }

    let earliest = timelineBookings[0].bounds.start
    let furthest = timelineBookings[0].bounds.end
    for (const { bounds } of timelineBookings) {
      if (isBefore(bounds.start, earliest)) earliest = bounds.start
      if (isAfter(bounds.end, furthest)) furthest = bounds.end
    }

    const totalDays = differenceInCalendarDays(furthest, earliest) + 1
    const span = Math.min(Math.max(totalDays, VISIBLE_DAYS), MAX_SPAN_DAYS)
    const s = startOfDay(earliest)
    const e = new Date(s.getTime() + (span - 1) * 86400000)
    const daysArr = eachDayOfInterval({ start: s, end: e })
    return { rangeStart: s, rangeEnd: e, days: daysArr }
  }, [timelineBookings, today])

  const gridWidth = days.length * DAY_WIDTH

  const todayOffset = useMemo(() => {
    const diff = differenceInCalendarDays(today, rangeStart)
    if (diff < 0 || diff >= days.length) return null
    return diff * DAY_WIDTH + DAY_WIDTH / 2
  }, [today, rangeStart, days.length])

  const openDialog = (mode: "cancel" | "reschedule", booking: TimelineBooking) => {
    setActiveBooking(booking)
    setDialogMode(mode)
    setCancelReason("")
    setRescheduleDate(booking.rescheduleRequest?.proposedSchedule?.scheduledStartDate?.slice(0, 10) || booking.scheduledStartDate?.slice(0, 10) || "")
    setRescheduleTime(booking.rescheduleRequest?.proposedSchedule?.scheduledStartTime || booking.scheduledStartTime || "")
    setRescheduleReason("")
    setRescheduleDescription("")
  }

  const closeDialog = () => {
    if (isSubmitting) return
    setDialogMode(null)
    setActiveBooking(null)
  }

  const withAuthHeaders = (json = true) => {
    const token = getAuthToken()
    const headers: Record<string, string> = {}
    if (json) headers["Content-Type"] = "application/json"
    if (token) headers.Authorization = `Bearer ${token}`
    return headers
  }

  const runMutation = async (bookingId: string, action: () => Promise<Response>, successMessage: string) => {
    setSubmittingBookingId(bookingId)
    try {
      const response = await action()
      const payload = await parseResponse(response)
      if (!response.ok || !payload?.success) {
        toast.error(getErrorText(payload, t("timeline.toasts.requestFailed")))
        return
      }

      toast.success(successMessage)
      await onBookingUpdated?.()
      closeDialog()
    } catch (error) {
      console.error("Booking timeline action failed:", error)
      toast.error(t("timeline.toasts.requestFailedRetry"))
    } finally {
      setSubmittingBookingId((current) => (current === bookingId ? null : current))
    }
  }

  const submitCancel = async () => {
    if (!activeBooking || !cancelReason.trim()) {
      toast.error(t("timeline.toasts.cancelReasonRequired"))
      return
    }
    setIsSubmitting(true)
    await runMutation(
      activeBooking._id,
      () =>
        fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${activeBooking._id}/cancel`, {
          method: "POST",
          credentials: "include",
          headers: withAuthHeaders(),
          body: JSON.stringify({ reason: cancelReason.trim() }),
        }),
      t("timeline.toasts.cancelled")
    )
    setIsSubmitting(false)
  }

  const submitReschedule = async () => {
    if (!activeBooking || !rescheduleDate || !rescheduleReason) {
      toast.error(t("timeline.toasts.rescheduleFieldsRequired"))
      return
    }

    const isDaysMode = resolveIsDaysMode(activeBooking)
    if (!isDaysMode && !rescheduleTime) {
      toast.error(t("timeline.toasts.startTimeRequired"))
      return
    }

    setIsSubmitting(true)
    await runMutation(
      activeBooking._id,
      () =>
        fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${activeBooking._id}/reschedule-request`, {
          method: "POST",
          credentials: "include",
          headers: withAuthHeaders(),
          body: JSON.stringify({
            scheduledStartDate: rescheduleDate,
            ...(isDaysMode ? {} : { scheduledStartTime: rescheduleTime }),
            reason: rescheduleReason,
            description: rescheduleDescription.trim() || undefined,
          }),
        }),
      t("timeline.toasts.rescheduled")
    )
    setIsSubmitting(false)
  }

  const handleStartExecution = async (bookingId: string) => {
    await runMutation(
      bookingId,
      () =>
        fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${bookingId}/status`, {
          method: "PUT",
          credentials: "include",
          headers: withAuthHeaders(),
          body: JSON.stringify({ status: "in_progress" }),
        }),
      t("timeline.toasts.executionStarted")
    )
  }

  const handleMilestoneAction = async (
    bookingId: string,
    index: number,
    action: "start" | "complete"
  ) => {
    await runMutation(
      bookingId,
      () =>
        fetch(
          `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/quotations/${bookingId}/milestones/${index}/work-status`,
          {
            method: "PATCH",
            credentials: "include",
            headers: withAuthHeaders(),
            body: JSON.stringify({ action }),
          }
        ),
      action === "start" ? t("timeline.toasts.milestoneStarted") : t("timeline.toasts.milestoneCompleted")
    )
  }

  const getNextMilestone = (booking: TimelineBooking) => {
    const milestones = booking.milestonePayments
    if (!milestones || milestones.length === 0) return null
    for (let i = 0; i < milestones.length; i++) {
      const ws = milestones[i].workStatus || "pending"
      if (ws === "in_progress") return { index: i, action: "complete" as const, title: milestones[i].title }
      if (ws === "pending") return { index: i, action: "start" as const, title: milestones[i].title }
    }
    return null
  }

  const handleCustomerConfirmCompletion = async (bookingId: string) => {
    const confirmed = window.confirm(t("timeline.toasts.confirmCompletion"))
    if (!confirmed) return
    await runMutation(
      bookingId,
      () =>
        fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${bookingId}/customer-confirm-completion`, {
          method: "POST",
          credentials: "include",
          headers: withAuthHeaders(),
        }),
      t("timeline.toasts.completionConfirmed")
    )
  }

  const handleRespondReschedule = async (bookingId: string, action: "accept" | "decline") => {
    const confirmed = window.confirm(
      action === "accept"
        ? t("timeline.toasts.acceptReschedule")
        : t("timeline.toasts.declineReschedule")
    )
    if (!confirmed) return

    await runMutation(
      bookingId,
      () =>
        fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${bookingId}/respond-reschedule`, {
          method: "POST",
          credentials: "include",
          headers: withAuthHeaders(),
          body: JSON.stringify({ action }),
        }),
      action === "accept" ? t("timeline.toasts.rescheduleAccepted") : t("timeline.toasts.rescheduleDeclined")
    )
  }

  const handleBarDoubleClick = useCallback((bookingId: string) => {
    router.push(`/bookings/${bookingId}`)
  }, [router])

  const buildTooltip = (booking: TimelineBooking, bounds: { start: Date; end: Date }) => {
    const parts: string[] = []
    if (booking.bookingNumber) parts.push(t("timeline.tooltip.booking", { value: booking.bookingNumber }))
    const addr = booking.location?.address
    if (addr) parts.push(t("timeline.tooltip.address", { value: addr }))
    const price = getBookingPrice(booking, formatMoney)
    if (price) parts.push(t("timeline.tooltip.price", { value: price }))
    // Hour mode shows start/end times; day mode stays date-only. Bounds (and
    // therefore the "end" line) cover execution time only, never the buffer.
    const schedule = getDisplaySchedule(booking)
    const showTimes = resolveTimelineShowTimes(booking)
    const startValue = formatDateLabel(schedule.scheduledStartDate || bounds.start, t("common.unscheduled"), dateFns, booking.scheduleTimeZone)
    // Hour mode keeps the recorded execution end that pairs with the recorded
    // end time. Day mode names the bar's own (execution-only) end day: the
    // recorded end when the bar ends there (a calendar date stays that date),
    // else the bar's calendar day as a date key, so no zone shift moves it.
    const recordedEnd = schedule.scheduledExecutionEndDate
    const barEndsAtRecordedEnd = toTimelineDate(recordedEnd)?.getTime() === bounds.end.getTime()
    const dayModeEnd = recordedEnd && barEndsAtRecordedEnd ? recordedEnd : format(bounds.end, "yyyy-MM-dd")
    const endValue = formatDateLabel(showTimes ? recordedEnd || bounds.end : dayModeEnd, t("common.unscheduled"), dateFns, booking.scheduleTimeZone)
    parts.push(t("timeline.tooltip.start", {
      value: showTimes ? `${startValue} ${schedule.scheduledStartTime}` : startValue,
    }))
    parts.push(t("timeline.tooltip.end", {
      value: showTimes ? `${endValue} ${schedule.scheduledEndTime}` : endValue,
    }))
    // Buffer stays a separate display: it never extends the timeline above.
    const executionEnd = toTimelineDate(schedule.scheduledExecutionEndDate)
    const bufferEnd = toTimelineDate(schedule.scheduledBufferEndDate)
    if (bufferEnd && (!executionEnd || bufferEnd.getTime() !== executionEnd.getTime())) {
      parts.push(t("timeline.tooltip.bufferEnd", {
        value: formatDateLabel(schedule.scheduledBufferEndDate || bufferEnd, t("common.unscheduled"), dateFns, booking.scheduleTimeZone),
      }))
    }
    return parts.join("\n")
  }

  const renderActionButtons = (booking: TimelineBooking) => {
    const btns: React.ReactNode[] = []
    const busy = submittingBookingId === booking._id
    const canShowPlanning =
      viewerRole === "professional" &&
      (booking.status === "booked" || booking.status === "in_progress") &&
      resolveIsDaysMode(booking)

    if (viewerRole === "professional" && booking.status === "booked") {
      btns.push(
        <Button key="cancel" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => openDialog("cancel", booking)}>
          <XCircle className="mr-1 h-3 w-3" />{t("timeline.actions.cancel")}
        </Button>,
        <Button key="reschedule" variant="outline" size="sm" className="h-6 text-[10px] px-1.5" onClick={() => openDialog("reschedule", booking)}>
          <RefreshCw className="mr-1 h-3 w-3" />{t("timeline.actions.reschedule")}
        </Button>
      )
      if (canShowPlanning) {
        btns.push(
          <Button key="planning" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50" onClick={() => setPlanningBookingId(booking._id)}>
            <CalendarRange className="mr-1 h-3 w-3" />{t("timeline.actions.planning")}
          </Button>
        )
      }
      const hasMilestones = booking.milestonePayments && booking.milestonePayments.length > 0
      const next = getNextMilestone(booking)
      if (next) {
        btns.push(
          <Button key="milestone" size="sm" className="h-6 text-[10px] px-1.5 bg-blue-600 text-white hover:bg-blue-700" onClick={() => handleMilestoneAction(booking._id, next.index, next.action)} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Play className="mr-1 h-3 w-3" />}
            {next.action === "start" ? t("timeline.actions.startMilestone") : t("timeline.actions.completeMilestone")}
          </Button>
        )
      } else if (!hasMilestones) {
        btns.push(
          <Button key="start" size="sm" className="h-6 text-[10px] px-1.5 bg-blue-600 text-white hover:bg-blue-700" onClick={() => handleStartExecution(booking._id)} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Play className="mr-1 h-3 w-3" />}
            {t("timeline.actions.startExecution")}
          </Button>
        )
      }
    }

    if (viewerRole === "professional" && booking.status === "in_progress") {
      const hasMilestones = booking.milestonePayments && booking.milestonePayments.length > 0
      const next = getNextMilestone(booking)
      if (next) {
        btns.push(
          <Button key="milestone-ip" size="sm" className="h-6 text-[10px] px-1.5 bg-blue-600 text-white hover:bg-blue-700" onClick={() => handleMilestoneAction(booking._id, next.index, next.action)} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Play className="mr-1 h-3 w-3" />}
            {next.action === "start" ? t("timeline.actions.startMilestone") : t("timeline.actions.completeMilestone")}
          </Button>
        )
      }
      if (canShowPlanning) {
        btns.push(
          <Button key="planning" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50" onClick={() => setPlanningBookingId(booking._id)}>
            <CalendarRange className="mr-1 h-3 w-3" />{t("timeline.actions.planning")}
          </Button>
        )
      }
      if (!next) {
        btns.push(
          <Button
            key="complete"
            size="sm"
            className="h-6 text-[10px] px-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
            onClick={() => startNavigation(() => router.push(`/bookings/${booking._id}?openCompletion=1`))}
            disabled={isNavigating}
          >
            {isNavigating ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <CheckCheck className="mr-1 h-3 w-3" />}
            {t("timeline.actions.complete")}
          </Button>
        )
      }
    }


    if (viewerRole === "customer" && booking.status === "rescheduling_requested") {
      btns.push(
        <Button key="accept" size="sm" className="h-6 text-[10px] px-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => handleRespondReschedule(booking._id, "accept")} disabled={busy}>
          {t("timeline.actions.accept")}
        </Button>,
        <Button key="refund" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => handleRespondReschedule(booking._id, "decline")} disabled={busy}>
          {t("timeline.actions.refund")}
        </Button>,
        <Button key="dispute" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-amber-200 text-amber-700 hover:bg-amber-50" onClick={() => router.push(`/bookings/${booking._id}?dispute=1`)} disabled={busy}>
          <XCircle className="mr-1 h-3 w-3" />{t("timeline.actions.dispute")}
        </Button>
      )
    }

    if (viewerRole === "customer" && booking.status === "professional_completed") {
      const hasPayableMilestoneNow = hasPayableMilestone(booking.milestonePayments)
      const hasOutstanding = hasOutstandingMilestones(booking.milestonePayments)
      const hasUnpaidExtras =
        typeof booking.extraCostTotal === "number" &&
        booking.extraCostTotal > 0 &&
        booking.extraCostStatus !== "confirmed" &&
        booking.extraCostStatus !== "disputed"
      if (hasPayableMilestoneNow) {
        btns.push(
          <Button key="pay-milestone" size="sm" className="h-6 text-[10px] px-1.5 bg-sky-600 text-white hover:bg-sky-700" onClick={() => router.push(`/bookings/${booking._id}`)}>
            <CreditCard className="mr-1 h-3 w-3" />{t("timeline.actions.payMilestone")}
          </Button>
        )
      }
      if (hasUnpaidExtras) {
        btns.push(
          <Button key="pay-extras" size="sm" className="h-6 text-[10px] px-1.5 bg-amber-600 text-white hover:bg-amber-700" onClick={() => router.push(`/bookings/${booking._id}?payExtras=1`)}>
            <CreditCard className="mr-1 h-3 w-3" />{t("timeline.actions.payExtras")}
          </Button>
        )
      }
      if (!hasOutstanding && !hasUnpaidExtras) {
        btns.push(
          <Button key="confirm-complete" size="sm" className="h-6 text-[10px] px-1.5 bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => handleCustomerConfirmCompletion(booking._id)} disabled={busy}>
            {busy ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <CheckCheck className="mr-1 h-3 w-3" />}
            {t("timeline.actions.confirm")}
          </Button>
        )
      }
      btns.push(
        <Button key="dispute" variant="outline" size="sm" className="h-6 text-[10px] px-1.5 border-rose-200 text-rose-700 hover:bg-rose-50" onClick={() => router.push(`/bookings/${booking._id}?dispute=1`)}>
          <XCircle className="mr-1 h-3 w-3" />{t("timeline.actions.dispute")}
        </Button>
      )
    }

    if (viewerRole === "customer" && (booking.status === "payment_pending" || booking.status === "quote_accepted")) {
      btns.push(
        <Button key="pay" size="sm" className="h-6 text-[10px] px-1.5 bg-amber-600 text-white hover:bg-amber-700" onClick={() => router.push(`/bookings/${booking._id}/payment`)}>
          <CreditCard className="mr-1 h-3 w-3" />{t("timeline.actions.pay")}
        </Button>
      )
    }

    return btns
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white/85 p-5 shadow-sm backdrop-blur">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{resolvedTitle}</h2>
          <p className="text-sm text-slate-600">{resolvedDescription}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs text-slate-500">
          {Object.entries(BAR_META).map(([key, meta]) => (
            <span key={key} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-2.5 py-1">
              <span className={`h-2.5 w-2.5 rounded-full ${meta.className.split(" ")[0]}`} />
              {t(meta.labelKey)}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="mb-3 flex items-center gap-2 text-xs text-slate-600">
          <Calendar className="h-3.5 w-3.5" />
          {t("timeline.window", {
            start: format(rangeStart, "MMM d, yyyy", { locale: dateFns }),
            end: format(rangeEnd, "MMM d, yyyy", { locale: dateFns }),
          })}
        </div>

        {timelineBookings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
            {resolvedEmptyLabel}
          </div>
        ) : (
          <div className="flex">
            {/* Fixed left column: booking labels + actions */}
            <div className="flex-shrink-0" style={{ width: `${ROW_LABEL_WIDTH}px` }}>
              {/* Header spacer */}
              <div className="h-[42px] border-b border-slate-200" />
              {/* Rows */}
              {timelineBookings.map(({ booking }) => {
                const projectName = booking.project?.title || booking.rfqData?.serviceType || t("timeline.bookingFallback")
                const counterpartyName = viewerRole === "professional"
                  ? booking.customer?.name
                  : booking.professional?.username || booking.professional?.name || booking.professional?.businessInfo?.companyName
                const actions = renderActionButtons(booking)
                const rowHeight = actions.length > 0 ? 72 : 48

                return (
                  <div key={booking._id} className="flex flex-col justify-center border-b border-slate-200 px-2 py-1.5 overflow-hidden" style={{ height: `${rowHeight}px` }}>
                    <p className="text-xs font-semibold text-slate-900 truncate leading-tight">{projectName}</p>
                    {counterpartyName && (
                      <p className="text-[10px] text-slate-500 truncate leading-tight">{counterpartyName}</p>
                    )}
                    {actions.length > 0 && (
                      <div className="flex flex-nowrap gap-1 mt-1 overflow-x-auto">
                        {actions}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Scrollable right area: timeline grid */}
            <div className="flex-1 overflow-x-auto" ref={scrollRef}>
              <div style={{ width: `${gridWidth}px`, position: "relative" }}>
                {/* Header row */}
                <div
                  className="flex border-b border-slate-200"
                  style={{ height: "42px" }}
                >
                  {days.map((day) => (
                    <div
                      key={day.toISOString()}
                      className={`flex-shrink-0 border-r border-slate-200 text-center text-[10px] flex flex-col justify-center ${isSameDay(day, today) ? "bg-blue-50 font-bold" : ""}`}
                      style={{ width: `${DAY_WIDTH}px` }}
                    >
                      <div className="font-medium text-slate-700 leading-tight">{format(day, "d", { locale: dateFns })}</div>
                      <div className="text-slate-500 leading-tight">{format(day, "MMM", { locale: dateFns })}</div>
                    </div>
                  ))}
                </div>

                {/* Booking rows */}
                {timelineBookings.map(({ booking, bounds }) => {
                  const barMeta = BAR_META[getTimelineBarKey(booking.status)]
                  const clippedStart = isBefore(bounds.start, rangeStart) ? rangeStart : bounds.start
                  const clippedEnd = isAfter(bounds.end, rangeEnd) ? rangeEnd : bounds.end
                  const left = differenceInCalendarDays(clippedStart, rangeStart) * DAY_WIDTH
                  const width = Math.max((differenceInCalendarDays(clippedEnd, clippedStart) + 1) * DAY_WIDTH, DAY_WIDTH)

                  const projectName = booking.project?.title || booking.rfqData?.serviceType || t("timeline.bookingFallback")
                  const counterpartyName = viewerRole === "professional"
                    ? booking.customer?.name
                    : booking.professional?.username || booking.professional?.name || booking.professional?.businessInfo?.companyName
                  const timelineSchedule = getDisplaySchedule(booking)
                  const timelineShowTimes = resolveTimelineShowTimes(booking)
                  const timeSuffix = timelineShowTimes
                    ? ` ${timelineSchedule.scheduledStartTime}–${timelineSchedule.scheduledEndTime}`
                    : ""
                  const barLabel = [projectName, counterpartyName].filter(Boolean).join(" — ") + timeSuffix
                  const actions = renderActionButtons(booking)
                  const rowHeight = actions.length > 0 ? 48 + 24 : 48

                  return (
                    <div key={booking._id} className="relative border-b border-slate-200" style={{ height: `${rowHeight}px` }}>
                      {/* Day grid background */}
                      <div className="absolute inset-0 flex">
                        {days.map((day) => (
                          <div
                            key={`bg-${booking._id}-${day.toISOString()}`}
                            className={`flex-shrink-0 border-r border-slate-100 ${day.getDay() === 0 || day.getDay() === 6 ? "bg-slate-100/60" : ""}`}
                            style={{ width: `${DAY_WIDTH}px`, height: "100%" }}
                          />
                        ))}
                      </div>
                      {/* Bar */}
                      <div
                        className={`absolute top-2 h-7 rounded-md px-2 text-[10px] font-medium leading-7 shadow-sm cursor-pointer select-none ${barMeta.className}`}
                        style={{ left: `${left}px`, width: `${width}px` }}
                        title={buildTooltip(booking, bounds)}
                        onDoubleClick={() => handleBarDoubleClick(booking._id)}
                      >
                        <span className="truncate block">{barLabel}</span>
                      </div>
                    </div>
                  )
                })}

                {/* Today vertical line */}
                {todayOffset !== null && (
                  <div
                    className="absolute top-0 bottom-0 w-px bg-red-500 z-10 pointer-events-none"
                    style={{ left: `${todayOffset}px` }}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Dialogs */}
      <Dialog open={dialogMode === "cancel"} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("timeline.cancelDialog.title")}</DialogTitle>
            <DialogDescription>{t("timeline.cancelDialog.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="timeline-cancel-reason">{t("timeline.cancelDialog.reason")}</Label>
              <Textarea
                id="timeline-cancel-reason"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                className="min-h-[100px]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeDialog} disabled={isSubmitting}>{t("common.back")}</Button>
              <Button className="bg-rose-600 text-white hover:bg-rose-700" onClick={submitCancel} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {t("timeline.cancelDialog.submit")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogMode === "reschedule"} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("timeline.rescheduleDialog.title")}</DialogTitle>
            <DialogDescription>{t("timeline.rescheduleDialog.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className={`grid gap-3 ${resolveIsDaysMode(activeBooking) ? '' : 'sm:grid-cols-2'}`}>
              <div className="space-y-2">
                <Label htmlFor="timeline-reschedule-date">{t("timeline.rescheduleDialog.newStartDate")}</Label>
                <AvailabilityDatePicker
                  id="timeline-reschedule-date"
                  projectId={activeBooking?.project?._id}
                  excludeBookingId={activeBooking?._id}
                  subprojectIndex={activeBooking?.selectedSubprojectIndex}
                  value={rescheduleDate}
                  onChange={setRescheduleDate}
                />
              </div>
              {!resolveIsDaysMode(activeBooking) && (
                <div className="space-y-2">
                  <Label htmlFor="timeline-reschedule-time">{t("timeline.rescheduleDialog.startTime")}</Label>
                  <Input id="timeline-reschedule-time" type="time" value={rescheduleTime} onChange={(event) => setRescheduleTime(event.target.value)} />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="timeline-reschedule-reason">{t("timeline.rescheduleDialog.reason")}</Label>
              <Select value={rescheduleReason} onValueChange={setRescheduleReason}>
                <SelectTrigger id="timeline-reschedule-reason">
                  <SelectValue placeholder={t("timeline.rescheduleDialog.selectReason")} />
                </SelectTrigger>
                <SelectContent>
                  {RESCHEDULE_REASONS.map((option) => (
                    <SelectItem key={option} value={option}>{rescheduleReasonLabel(option)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="timeline-reschedule-description">{t("timeline.rescheduleDialog.descriptionLabel")}</Label>
              <Textarea
                id="timeline-reschedule-description"
                value={rescheduleDescription}
                onChange={(event) => setRescheduleDescription(event.target.value)}
                className="min-h-[80px]"
                placeholder={t("timeline.rescheduleDialog.descriptionPlaceholder")}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={closeDialog} disabled={isSubmitting}>{t("common.back")}</Button>
              <Button
                onClick={submitReschedule}
                disabled={
                  isSubmitting ||
                  !rescheduleDate ||
                  !rescheduleReason ||
                  (!resolveIsDaysMode(activeBooking) && !rescheduleTime)
                }
              >
                {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {t("timeline.rescheduleDialog.submit")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <PlanningDialog
        open={planningBookingId !== null}
        bookingId={planningBookingId}
        onClose={() => setPlanningBookingId(null)}
        onUpdated={onBookingUpdated}
      />
    </div>
  )
}
