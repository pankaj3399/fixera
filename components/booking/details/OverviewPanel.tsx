"use client"

import { useMemo } from "react"
import Link from "next/link"
import { professionalHref, projectHref } from "@/lib/dashboardOverview"
import { priceModelKey } from "@/lib/priceModel"
import { useTranslations } from "next-intl"
import { Badge } from "@/components/ui/badge"
import { CreditCard, FileText, Package, ShieldCheck, User } from "lucide-react"
import { useCurrency } from "@/contexts/CurrencyContext"
import { useFormatLocale } from "@/lib/i18n/useFormatLocale"
import { useAuth } from "@/contexts/AuthContext"
import { canAccessAdminPage } from "@/lib/adminRbac"
import {
  buildAdminDetailLinks,
  buildQuoteAnchors,
  durationLabel,
  formatCalendarDate,
  formatInstant,
  formatScheduleTimeRange,
  ownRecordedCurrency,
  recordedScheduleTimeZone,
  resolvePanelHourMode,
} from "@/lib/bookingDetails"
import { overviewPayout } from "@/lib/booking/overviewPayout"
import type { BookingDetailsDto, RawBookingRecord, DetailViewerRole } from "@/types/bookingDetails"
import type { DetailTab, DetailTabUnavailableReason } from "@/lib/bookingDetails"
import { AdminReferencesCard } from "./AdminReferencesCard"
import { formatIntakeWindow } from "@/lib/calendar/renovationEvents"
import {
  DetailCard,
  DetailField,
  DurationText,
  EnumText,
  MoneyText,
  NoticeList,
  PartyCard,
  ProvenanceBadge,
  StatusText,
  TimeZoneNote,
  useDetailDisplayTimeZone,
  useDetailT,
} from "./DetailPrimitives"
import { useCatalogNames } from "@/lib/catalog/catalogNames"

interface OverviewPanelProps {
  booking: RawBookingRecord
  details: BookingDetailsDto | null
  viewerRole: DetailViewerRole | null
  pathname: string
  search: string
  onSelectTab: (tab: "booking" | "quotation" | "payments" | "activity", hash?: string) => void
  /** Tabs that are greyed out (BPQ-1/BPQ-2); their shortcuts are not offered. */
  unavailableTabs?: Partial<Record<DetailTab, DetailTabUnavailableReason>>
}

const DETAIL_STATUS_STYLES: Record<string, string> = {
  rfq: "bg-indigo-50 text-indigo-700 border-indigo-100",
  rfq_accepted: "bg-violet-50 text-violet-700 border-violet-100",
  draft_quote: "bg-slate-50 text-slate-700 border-slate-100",
  quoted: "bg-blue-50 text-blue-700 border-blue-100",
  quote_accepted: "bg-emerald-50 text-emerald-700 border-emerald-100",
  quote_rejected: "bg-rose-50 text-rose-700 border-rose-100",
  payment_pending: "bg-amber-50 text-amber-700 border-amber-100",
  booked: "bg-emerald-50 text-emerald-700 border-emerald-100",
  rescheduling_requested: "bg-amber-50 text-amber-700 border-amber-100",
  in_progress: "bg-sky-50 text-sky-700 border-sky-100",
  professional_completed: "bg-amber-50 text-amber-700 border-amber-100",
  completed: "bg-teal-50 text-teal-700 border-teal-100",
  cancelled: "bg-rose-50 text-rose-700 border-rose-100",
  refunded: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-100",
  dispute: "bg-red-50 text-red-700 border-red-100",
}

const firstRecorded = <T,>(...values: Array<T | null | undefined>): T | undefined => values.find((value) => value != null) as T | undefined

export function OverviewPanel({
  booking,
  details,
  viewerRole,
  pathname,
  search,
  onSelectTab,
  unavailableTabs,
}: OverviewPanelProps) {
  const tabAvailable = (tab: DetailTab) => !unavailableTabs?.[tab]
  const t = useTranslations("bookings")
  const { serviceName, categoryName } = useCatalogNames()
  const dt = useDetailT()
  const { formatMoney } = useCurrency()
  const { intl } = useFormatLocale()
  const { user } = useAuth()
  const displayTimeZone = useDetailDisplayTimeZone(
    recordedScheduleTimeZone(details, booking.scheduleTimeZone)
  )

  const overview = details?.booking
  const snapshot = details?.bookingSnapshot
  const parties = details?.parties
  const schedule = {
    preferredStartDate: overview?.schedule?.preferredStartDate ?? snapshot?.schedule?.preferredStartDate ?? null,
    preferredStartTime: overview?.schedule?.preferredStartTime ?? snapshot?.schedule?.preferredStartTime ?? null,
    scheduledStartDate: overview?.schedule?.scheduledStartDate ?? snapshot?.schedule?.scheduledStartDate ?? null,
    scheduledStartTime: overview?.schedule?.scheduledStartTime ?? snapshot?.schedule?.scheduledStartTime ?? null,
    scheduledEndTime: overview?.schedule?.scheduledEndTime ?? snapshot?.schedule?.scheduledEndTime ?? null,
    scheduledExecutionEndDate:
      overview?.schedule?.scheduledExecutionEndDate ?? snapshot?.schedule?.scheduledExecutionEndDate ?? null,
    scheduledBufferStartDate:
      overview?.schedule?.scheduledBufferStartDate ?? snapshot?.schedule?.scheduledBufferStartDate ?? null,
    scheduledBufferEndDate:
      overview?.schedule?.scheduledBufferEndDate ?? snapshot?.schedule?.scheduledBufferEndDate ?? null,
    actualStartDate: overview?.schedule?.actualStartDate ?? null,
    actualEndDate: overview?.schedule?.actualEndDate ?? null,
    timeZone: overview?.schedule?.timeZone ?? snapshot?.schedule?.timeZone ?? null,
    timeZoneRecorded:
      overview?.schedule?.timeZoneRecorded ?? snapshot?.schedule?.timeZoneRecorded ?? false,
    reschedulePending: overview?.schedule?.reschedulePending ?? false,
    offlinePlanning: overview?.schedule?.offlinePlanning ?? false,
  }
  const recordedScheduleZone = recordedScheduleTimeZone(details, booking.scheduleTimeZone)
  // Hour mode (23a): show the recorded start AND end time only when the
  // booking is positively hour mode; day mode and unknown mode stay date-only
  // even if a stale/recorded start time is present.
  const hourMode = resolvePanelHourMode(booking, details)
  const scheduleTimeRange = hourMode
    ? formatScheduleTimeRange(
        schedule?.scheduledStartTime || booking.scheduledStartTime || null,
        schedule?.scheduledEndTime || booking.scheduledEndTime || null
      )
    : null
  const quote = overview?.quote || details?.quotation
  const payment = overview?.payment
  const extraCosts = overview?.extraCosts || details?.extraCosts
  const extraCostsTotal =
    extraCosts && "total" in extraCosts
      ? (extraCosts.total as number | null | undefined)
      : (extraCosts as { totalProfessionalAmount?: number | null } | null | undefined)?.totalProfessionalAmount
  const extraCostsCustomerTotal =
    extraCosts && "customerTotal" in extraCosts
      ? (extraCosts.customerTotal as number | null | undefined) ?? null
      : (extraCosts as { totalCustomerAmount?: number | null } | null | undefined)?.totalCustomerAmount ?? null
  const warranty = overview?.warranty || booking.warrantyCoverage

  const snapshotRecorded = Boolean(snapshot?.immutable || snapshot?.capturedAt)
  const title =
    snapshot?.project?.title ||
    (snapshotRecorded ? overview?.title : null) ||
    booking.rfqData?.serviceType ||
    booking.professional?.username ||
    t("page.defaultTitle")
  const bookingNumber = overview?.bookingNumber || booking.bookingNumber
  const serviceType = overview?.serviceType || details?.wizard?.rfq?.serviceType || booking.rfqData?.serviceType
  // A recorded snapshot describes the booking as it was made; do not top up
  // its missing values from the live project, which is labelled differently.
  const category =
    overview?.category || snapshot?.project?.category || (snapshotRecorded ? undefined : booking.project?.category)
  const service =
    overview?.service || snapshot?.project?.service || (snapshotRecorded ? undefined : booking.project?.service)
  const createdAt = overview?.createdAt || booking.createdAt
  const updatedAt = overview?.updatedAt || booking.updatedAt
  const location = overview?.location || snapshot?.location || booking.location
  const basePaymentRecord = details?.payments?.base || null
  // Round 6: the professional's current payout; summed over milestones.
  const payout = viewerRole !== "customer" ? overviewPayout(details?.payments?.records) : null
  const refundedTotal = payment?.refundedTotal ?? booking.payment?.refundAmount
  const currency = basePaymentRecord
    ? ownRecordedCurrency(basePaymentRecord)
    : payment?.currency || booking.payment?.currency || null
  const extraCostsCurrency = details?.extraCosts
    ? ownRecordedCurrency(details.extraCosts)
    : overview?.extraCosts?.currencySource === "not_recorded"
      ? null
      : overview?.extraCosts?.currency || null

  const quoteNumber = quote && "quotationNumber" in quote ? quote.quotationNumber : details?.quotation?.quotationNumber
  const currentVersion =
    quote && "currentVersion" in quote ? quote.currentVersion : details?.quotation?.currentVersion ?? booking.currentQuoteVersion
  const acceptedVersion =
    details?.quotation?.acceptedVersion ||
    (quote && "acceptedVersion" in quote && typeof quote.acceptedVersion === "number"
      ? {
          version: quote.acceptedVersion,
          source: "acceptedVersionSource" in quote ? quote.acceptedVersionSource : undefined,
        }
      : null)
  // Each field falls back field-by-field to the values recorded for the same version, never to a newer quote.
  // The version the summary describes: the accepted one when recorded, else the current one.
  const sameVersion = booking.quoteVersions?.find((version) => version.version === (acceptedVersion?.version ?? currentVersion))
  const professionalTotal = firstRecorded(
    overview?.quote?.totalAmount,
    quote && "totalAmountProfessional" in quote ? quote.totalAmountProfessional : undefined,
    quote && "totalAmount" in quote ? quote.totalAmount : undefined,
    details?.quotation?.totalAmountProfessional,
    sameVersion?.totalAmount,
    booking.quote?.amount,
  )
  const quoteCurrency = overview?.quote ? overview.quote.currency :
    (quote && "currency" in quote ? quote.currency : undefined) || details?.quotation?.currency || booking.quote?.currency
  const quoteStatus =
    (quote && "status" in quote ? quote.status : undefined) ||
    details?.quotation?.status ||
    (booking.quote ? "legacy" : null)
  const validUntil = firstRecorded(
    overview?.quote?.validUntil,
    quote && "validUntil" in quote ? quote.validUntil : undefined,
    sameVersion?.validUntil,
    booking.quote?.validUntil,
  )
  const quoteAnchors = buildQuoteAnchors(pathname, search, acceptedVersion?.version ?? currentVersion)

  const notices = useMemo(
    () => [...(details?.meta?.notices || []), ...(snapshot?.notices || [])],
    [details?.meta?.notices, snapshot?.notices]
  )

  const adminLinks = useMemo(
    () =>
      buildAdminDetailLinks({
        viewerRole,
        bookingId: booking._id,
        // Links are shown only when the destination page's own gate lets this admin in.
        permissions: {
          bookingsRead: canAccessAdminPage(user, "/admin/bookings"),
          disputesRead: canAccessAdminPage(user, "/admin/disputes"),
          warrantyRead: canAccessAdminPage(user, "/admin/warranty-claims"),
          paymentsRead: canAccessAdminPage(user, "/admin/payments"),
        },
        claimNumber: details?.warrantyClaims?.[0]?.claimNumber,
        hasDispute: Boolean(booking.dispute?.raisedAt || details?.extraCosts?.dispute),
        hasPayment: Boolean(booking.payment || details?.payments),
      }),
    [booking._id, booking.dispute?.raisedAt, booking.payment, user, details?.extraCosts?.dispute, details?.payments, details?.warrantyClaims, viewerRole]
  )

  const dtoAdminKeys = details?.adminLinks
    ? new Set(
        Object.entries(details.adminLinks)
          .filter(([, value]) => Boolean(value))
          .map(([key]) => (key === "warrantyClaims" ? "warranty" : key))
      )
    : null
  const visibleAdminLinks = dtoAdminKeys
    ? adminLinks.filter((link) => dtoAdminKeys.has(link.key))
    : adminLinks
  const liveProject = snapshot?.currentProjectReference?.project || (booking.project ? {
    id: booking.project._id,
    title: booking.project.title,
    category: booking.project.category,
    service: booking.project.service,
  } : null)

  // Card bullet: project title links to the project page; the professional to
  // their public profile (not for anonymized/deleted accounts).
  const linkedProjectId = (() => {
    const raw = (booking.project as { _id?: unknown } | null | undefined)?._id ?? liveProject?.id ?? null
    return typeof raw === "string" && /^[a-f0-9]{24}$/i.test(raw) ? raw : null
  })()
  const linkedProfessionalId = (() => {
    const pro = booking.professional as { _id?: unknown; isAnonymized?: boolean; deletedAt?: unknown } | null | undefined
    if (!pro || pro.isAnonymized || pro.deletedAt) return null
    return typeof pro._id === "string" && /^[a-f0-9]{24}$/i.test(pro._id) ? pro._id : null
  })()

  return (
    <div className="space-y-4">
      <DetailCard
        title={
          <span className="flex flex-wrap items-center gap-2">
            <Package className="h-4 w-4 text-indigo-500" />
            {linkedProjectId ? (
              <Link href={projectHref(linkedProjectId)} className="hover:underline">
                {title}
              </Link>
            ) : (
              title
            )}
            <Badge
              variant="outline"
              className={`rounded-full px-2 py-0.5 text-[10px] capitalize ${
                DETAIL_STATUS_STYLES[booking.status || ""] || "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              {t.has(`status.${booking.status}` as never)
                ? t(`status.${booking.status}` as never)
                : booking.status?.replace(/_/g, " ") || dt("fields.unknown", "Unknown")}
            </Badge>
          </span>
        }
        description={t("page.subtitle")}
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DetailField label={dt("fields.bookingNumber", "Booking number")} empty={!bookingNumber}>
            <span className="font-mono text-xs">{bookingNumber}</span>
          </DetailField>
          <DetailField label={dt("fields.bookingType", "Booking type")} empty={!booking.bookingType}>
            {booking.bookingType === "project"
              ? dt("fields.typeProject", "Project booking")
              : booking.bookingType === "professional"
              ? dt("fields.typeProfessional", "Professional booking")
              : booking.bookingType}
          </DetailField>
          <DetailField label={dt("fields.priceModel", "Price model")} empty={!details?.booking?.priceModel}>
            <EnumText prefix="details.enums.pricingType" value={priceModelKey(details?.booking?.priceModel) ?? details?.booking?.priceModel} />
          </DetailField>
          <DetailField label={dt("fields.serviceType", "Service type")} empty={!serviceType}>{serviceName(serviceType)}</DetailField>
          <DetailField label={dt("fields.category", "Category")} empty={!category}>{categoryName(category)}</DetailField>
          <DetailField label={dt("fields.service", "Service")} empty={!service}>{serviceName(service)}</DetailField>
          <DetailField label={dt("fields.createdAt", "Requested / created")} empty={!createdAt}>
            {formatInstant(createdAt, intl, displayTimeZone.timeZone)}
          </DetailField>
          <DetailField label={dt("fields.updatedAt", "Last updated")} empty={!updatedAt}>
            {formatInstant(updatedAt, intl, displayTimeZone.timeZone)}
          </DetailField>
          <DetailField label={dt("fields.requestedStart", "Requested start")} empty={!booking.rfqData?.preferredStartDate && !schedule?.preferredStartDate}>
            {formatCalendarDate(booking.rfqData?.preferredStartDate || schedule?.preferredStartDate, intl) ||
              booking.rfqData?.preferredStartDate ||
              schedule?.preferredStartDate}
          </DetailField>
          <DetailField label={dt("fields.urgency", "Urgency")} empty={!booking.rfqData?.urgency}>
            <EnumText prefix="urgency" value={booking.rfqData?.urgency} />
          </DetailField>
          <DetailField
            label={dt("fields.budget", "Budget")}
            empty={!booking.rfqData?.budget || (booking.rfqData.budget.min == null && booking.rfqData.budget.max == null)}
          >
            {booking.rfqData?.budget ? (
              <span className="tabular-nums">
                {booking.rfqData.budget.min != null && booking.rfqData.budget.max != null ? (
                  <>
                    <MoneyText
                      amount={booking.rfqData.budget.min}
                      currency={booking.rfqData.budget.currency}
                      formatMoney={formatMoney}
                    />{" "}
                    –{" "}
                    <MoneyText
                      amount={booking.rfqData.budget.max}
                      currency={booking.rfqData.budget.currency}
                      formatMoney={formatMoney}
                    />
                  </>
                ) : (
                  <MoneyText
                    amount={booking.rfqData.budget.min ?? booking.rfqData.budget.max}
                    currency={booking.rfqData.budget.currency}
                    formatMoney={formatMoney}
                  />
                )}
              </span>
            ) : null}
          </DetailField>
        </dl>
        <TimeZoneNote timeZone={displayTimeZone.timeZone} recorded={displayTimeZone.recorded} />
      </DetailCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DetailCard title={dt("overview.schedule", "Schedule")}>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DetailField label={dt("fields.scheduledStart", "Scheduled start")} empty={!schedule?.scheduledStartDate && !booking.scheduledStartDate}>
              {formatCalendarDate(schedule?.scheduledStartDate || booking.scheduledStartDate, intl, recordedScheduleZone) ||
                schedule?.scheduledStartDate ||
                booking.scheduledStartDate}
              {scheduleTimeRange ? (
                <span className="ml-1 text-xs text-gray-500">{scheduleTimeRange}</span>
              ) : null}
            </DetailField>
            <DetailField
              label={dt("fields.scheduledExecutionEnd", "Scheduled execution end")}
              empty={!schedule?.scheduledExecutionEndDate && !booking.scheduledExecutionEndDate && !booking.scheduledEndDate}
            >
              {formatCalendarDate(schedule?.scheduledExecutionEndDate || booking.scheduledExecutionEndDate || booking.scheduledEndDate, intl, recordedScheduleZone) ||
                schedule?.scheduledExecutionEndDate ||
                booking.scheduledExecutionEndDate ||
                booking.scheduledEndDate}
            </DetailField>
            <DetailField label={dt("fields.bufferStart", "Buffer start")} empty={!schedule?.scheduledBufferStartDate && !booking.scheduledBufferStartDate}>
              {formatCalendarDate(schedule?.scheduledBufferStartDate || booking.scheduledBufferStartDate, intl, recordedScheduleZone) ||
                schedule?.scheduledBufferStartDate ||
                booking.scheduledBufferStartDate}
            </DetailField>
            <DetailField label={dt("fields.bufferEnd", "Buffer end")} empty={!schedule?.scheduledBufferEndDate && !booking.scheduledBufferEndDate}>
              {formatCalendarDate(schedule?.scheduledBufferEndDate || booking.scheduledBufferEndDate, intl, recordedScheduleZone) ||
                schedule?.scheduledBufferEndDate ||
                booking.scheduledBufferEndDate}
            </DetailField>
            <DetailField label={dt("fields.actualStart", "Actual start")} empty={!schedule?.actualStartDate && !booking.actualStartDate}>
              {formatCalendarDate(schedule?.actualStartDate || booking.actualStartDate, intl) || schedule?.actualStartDate || booking.actualStartDate}
            </DetailField>
            <DetailField label={dt("fields.actualEnd", "Actual end")} empty={!schedule?.actualEndDate && !booking.actualEndDate}>
              {formatCalendarDate(schedule?.actualEndDate || booking.actualEndDate, intl) || schedule?.actualEndDate || booking.actualEndDate}
            </DetailField>
            <DetailField label={dt("fields.timeZone", "Schedule time zone")} empty={!recordedScheduleZone}>
              {recordedScheduleZone}
            </DetailField>
            {booking.intakeSchedule?.startDate ? (
              <DetailField label={dt("fields.intakeMeeting", "Intake meeting")}>
                {formatIntakeWindow(booking.intakeSchedule, intl)}
                {booking.intakeSchedule.status === "cancelled"
                  ? ` (${dt("fields.intakeMeetingCancelled", "Cancelled")})`
                  : null}
              </DetailField>
            ) : null}
            <DetailField label={dt("fields.reschedulePending", "Reschedule pending")}>
              {schedule?.reschedulePending || booking.rescheduleRequest?.status === "pending"
                ? t("common.yes")
                : t("common.no")}
            </DetailField>
          </dl>
          {schedule?.offlinePlanning || booking.offlinePlanning ? (
            <p role="note" className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              {dt(
                "fields.offlinePlanningNote",
                "Planned offline by the professional: the dates come from the quotation and block no calendar."
              )}
            </p>
          ) : null}
          {booking.needsNewStartDate ? (
            <div role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-medium">{dt("fields.needsNewStartDate", "Start date needed")}</p>
              <p className="mt-1">
                {viewerRole === "customer"
                  ? dt(
                      "fields.needsNewStartDateCustomer",
                      "Your payment went through, but another booking took your start date while it was pending. Your professional will propose a new start date for you to accept."
                    )
                  : dt(
                      "fields.needsNewStartDateProfessional",
                      "The customer paid after their start date hold expired, and another booking took these dates. Propose a new start date with a reschedule request."
                    )}
              </p>
            </div>
          ) : null}
          {!recordedScheduleZone ? (
            <NoticeList notices={[{ code: "SCHEDULE_TIMEZONE_NOT_RECORDED", severity: "info", entity: "schedule" }]} />
          ) : null}
        </DetailCard>

        <DetailCard title={dt("overview.location", "Service address")}>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DetailField label={dt("fields.address", "Address")} empty={!location?.address}>{location?.address}</DetailField>
            <DetailField label={dt("fields.city", "City")} empty={!location?.city}>{location?.city}</DetailField>
            <DetailField label={dt("fields.postalCode", "Postal code")} empty={!location?.postalCode}>{location?.postalCode}</DetailField>
            <DetailField label={dt("fields.country", "Country")} empty={!location?.country}>{location?.country}</DetailField>
          </dl>
        </DetailCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <DetailCard
          title={
            <span className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-500" />
              {dt("overview.quote", "Quotation")}
            </span>
          }
        >
          {!quoteNumber && currentVersion == null && professionalTotal == null ? (
            <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-gray-600">
              {dt("overview.noQuote", "No quotation recorded for this booking.")}
            </p>
          ) : null}
          <dl className="space-y-3">
            <DetailField label={dt("fields.quotationNumber", "Quotation number")} empty={!quoteNumber}>
              <a
                href={quoteAnchors.version}
                className="font-mono text-xs text-indigo-700 underline"
                onClick={(event) => {
                  event.preventDefault()
                  onSelectTab("quotation", quoteAnchors.version.includes("#") ? `#${quoteAnchors.version.split("#")[1]}` : "#quotation")
                }}
              >
                {quoteNumber}
              </a>
            </DetailField>
            <DetailField label={dt("fields.currentVersion", "Current version")} empty={currentVersion == null}>
              {currentVersion != null ? `v${currentVersion}` : null}
            </DetailField>
            <DetailField label={dt("fields.acceptedVersion", "Accepted version")} empty={acceptedVersion?.version == null}>
              {acceptedVersion?.version != null ? (
                <>
                  <span className="font-mono text-xs">v{acceptedVersion.version}</span>
                  {acceptedVersion.source === "inferred_current" ? (
                    <ProvenanceBadge tone="amber">{dt("fields.inferred", "inferred")}</ProvenanceBadge>
                  ) : null}
                </>
              ) : null}
            </DetailField>
            <DetailField label={dt("fields.quoteStatus", "Quote status")} empty={!quoteStatus}>
              <StatusText value={quoteStatus} />
            </DetailField>
            {viewerRole !== "customer" && (
              <DetailField label={dt("fields.professionalTotal", "Professional amount (excl. commission)")} empty={professionalTotal == null}>
                <MoneyText amount={professionalTotal} currency={quoteCurrency} formatMoney={formatMoney} />
              </DetailField>
            )}
            <DetailField label={dt("fields.firstPossibleStart", "First possible start")} empty={!details?.booking?.quote?.firstPossibleStart}>
              {formatCalendarDate(details?.booking?.quote?.firstPossibleStart, intl)}
            </DetailField>
            <DetailField label={dt("fields.quoteDate", "Quote date")} empty={!details?.booking?.quote?.createdAt}>
              {formatInstant(details?.booking?.quote?.createdAt, intl, displayTimeZone.timeZone)}
            </DetailField>
            <DetailField label={dt("fields.validUntil", "Valid until")} empty={!validUntil}>
              {formatCalendarDate(validUntil, intl) || validUntil}
            </DetailField>
          </dl>
          {tabAvailable("quotation") && (
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={quoteAnchors.version}
                className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                onClick={(event) => {
                  event.preventDefault()
                  onSelectTab("quotation", quoteAnchors.version.includes("#") ? `#${quoteAnchors.version.split("#")[1]}` : "#quotation")
                }}
              >
                {dt("overview.openQuotation", "Open quotation details")}
              </a>
            </div>
          )}
        </DetailCard>

        <DetailCard
          title={
            <span className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-indigo-500" />
              {dt("overview.payment", "Payment")}
            </span>
          }
        >
          <dl className="space-y-3">
            <DetailField label={dt("fields.paymentStatus", "Payment status")} empty={!payment?.status && !booking.payment?.status}>
              <StatusText value={payment?.status || booking.payment?.status} />
            </DetailField>
            <DetailField label={dt("fields.netAmount", "Net amount")} empty={(payment?.netAmount ?? booking.payment?.netAmount) == null}>
              <MoneyText amount={payment?.netAmount ?? booking.payment?.netAmount} currency={currency} formatMoney={formatMoney} />
            </DetailField>
            <DetailField label={dt("fields.vatAmount", "VAT amount")} empty={(payment?.vatAmount ?? booking.payment?.vatAmount) == null}>
              <MoneyText amount={payment?.vatAmount ?? booking.payment?.vatAmount} currency={currency} formatMoney={formatMoney} />
            </DetailField>
            <DetailField label={dt("fields.totalWithVat", "Total incl. VAT")} empty={(payment?.totalWithVat ?? booking.payment?.totalWithVat) == null}>
              <MoneyText amount={payment?.totalWithVat ?? booking.payment?.totalWithVat} currency={currency} formatMoney={formatMoney} />
            </DetailField>
            <DetailField label={dt("fields.discount", "Discount")} empty={!((payment?.discountTotal ?? booking.payment?.discount?.totalDiscount ?? 0) > 0)}>
              <MoneyText
                amount={payment?.discountTotal ?? booking.payment?.discount?.totalDiscount}
                currency={currency}
                formatMoney={formatMoney}
              />
            </DetailField>
            {/* The refund is the customer's money back, incl. VAT; the professional's share shows in the payout below. */}
            <DetailField
              label={viewerRole === "customer"
                ? dt("fields.refundedInclVat", "Refunded (incl. VAT)")
                : dt("fields.refundedToCustomerInclVat", "Refunded to customer (incl. VAT)")}
              empty={refundedTotal == null}
            >
              <MoneyText amount={refundedTotal} currency={currency} formatMoney={formatMoney} />
            </DetailField>
            {payout ? (
              <>
                <DetailField
                  label={payout.milestoneCount > 0
                    ? dt("fields.currentPayoutMilestones", "Professional payout (all milestones)")
                    : dt("fields.currentPayout", "Professional payout")}
                  empty={payout.amount == null}
                >
                  <MoneyText amount={payout.amount} currency={currency} formatMoney={formatMoney} />
                </DetailField>
                <DetailField label={dt("fields.lastPayoutAt", "Last payout")} empty={!payout.lastPayoutAt}>
                  {formatInstant(payout.lastPayoutAt, intl, displayTimeZone.timeZone)}
                </DetailField>
              </>
            ) : null}
            <DetailField label={dt("fields.currency", "Currency")} empty={!currency}>{currency}</DetailField>
          </dl>
          <div className="flex flex-wrap gap-2 pt-1">
            {tabAvailable("payments") ? (
              <button
                type="button"
                onClick={() => onSelectTab("payments")}
                className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {dt("overview.openPayments", "Open payment records")}
              </button>
            ) : null}
          </div>
        </DetailCard>

        <DetailCard
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-500" />
              {dt("overview.warranty", "Warranty & extras")}
            </span>
          }
        >
          <dl className="space-y-3">
            <DetailField
              label={dt("fields.warrantyDuration", "Warranty duration")}
              empty={!durationLabel(warranty?.duration)}
            >
              <DurationText duration={warranty?.duration} />
            </DetailField>
            <DetailField label={dt("fields.warrantyStart", "Warranty starts")} empty={!warranty?.startsAt}>
              {formatCalendarDate(warranty?.startsAt, intl) || warranty?.startsAt}
            </DetailField>
            <DetailField label={dt("fields.warrantyEnd", "Warranty ends")} empty={!warranty?.endsAt}>
              {formatCalendarDate(warranty?.endsAt, intl) || warranty?.endsAt}
            </DetailField>
            <DetailField label={dt("fields.warrantySource", "Warranty source")} empty={!warranty?.source}>
              <EnumText prefix="details.enums.warrantySource" value={warranty?.source} />
            </DetailField>
            {viewerRole !== "customer" ? (
              <DetailField label={dt("fields.extraCostsProfessional", "Completion extras (professional amount)")} empty={(extraCostsTotal ?? booking.extraCostTotal) == null}>
                <MoneyText
                  amount={(extraCostsTotal ?? booking.extraCostTotal) as number | null | undefined}
                  currency={extraCostsCurrency}
                  formatMoney={formatMoney}
                />
              </DetailField>
            ) : null}
            {viewerRole !== "professional" ? (
              <DetailField label={dt("fields.extraCostsCustomer", "Completion extras (your price, excl. VAT)")} empty={extraCostsCustomerTotal == null}>
                <MoneyText amount={extraCostsCustomerTotal} currency={extraCostsCurrency} formatMoney={formatMoney} />
              </DetailField>
            ) : null}
            <DetailField label={dt("fields.extraCostsStatus", "Completion extras status")} empty={!extraCosts?.status && !booking.extraCostStatus}>
              <StatusText value={extraCosts?.status || booking.extraCostStatus} />
            </DetailField>
          </dl>
        </DetailCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PartyCard
          title={
            <span className="flex items-center gap-2">
              <User className="h-4 w-4 text-slate-600" />
              {dt("parties.customer", "Customer")}
            </span>
          }
          party={parties?.customer || (booking.customer ? {
            id: booking.customer._id,
            deletedAt: booking.customer.deletedAt,
            isAnonymized: booking.customer.isAnonymized,
            name: booking.customer.name,
            username: booking.customer.username,
            customerType: booking.customer.customerType,
            businessName: booking.customer.businessName,
            email: booking.customer.email,
            phone: booking.customer.phone,
            vatNumber: viewerRole === "admin" ? booking.customer.vatNumber : null,
            address: booking.customer.location,
            timeZone: booking.customer.timezone,
          } : null)}
          role="customer"
          labels={{
            name: dt("parties.name", "Name"),
            username: dt("parties.username", "Username"),
            businessName: dt("parties.businessName", "Business name"),
            email: dt("parties.email", "Email"),
            phone: dt("parties.phone", "Phone"),
            vat: dt("parties.vat", "VAT number"),
            website: dt("parties.website", "Website"),
            city: dt("parties.city", "City"),
            postalCode: dt("parties.postalCode", "Postal code"),
            country: dt("parties.country", "Country"),
            timeZone: dt("parties.timeZone", "Time zone"),
            customerType: dt("parties.customerType", "Customer type"),
          }}
        />
        <PartyCard
          title={
            <span className="flex items-center gap-2">
              <Package className="h-4 w-4 text-slate-600" />
              {dt("parties.professional", "Professional")}
              {linkedProfessionalId && viewerRole !== "professional" ? (
                <Link
                  href={professionalHref(linkedProfessionalId)}
                  className="text-xs font-normal text-indigo-600 hover:underline"
                >
                  {dt("parties.viewProfile", "View profile")}
                </Link>
              ) : null}
            </span>
          }
          party={parties?.professional || (booking.professional ? {
            id: booking.professional._id,
            deletedAt: booking.professional.deletedAt,
            isAnonymized: booking.professional.isAnonymized,
            name: viewerRole === "customer" ? null : booking.professional.name,
            username: booking.professional.username,
            companyName: booking.professional.businessInfo?.companyName,
            email: viewerRole === "admin" ? booking.professional.email : null,
            phone: viewerRole === "admin" ? booking.professional.phone : null,
            vatNumber: viewerRole === "admin" ? booking.professional.businessInfo?.vatNumber : null,
            website: booking.professional.businessInfo?.website,
            address: booking.professional.location,
            timeZone: booking.professional.businessInfo?.timezone,
          } : null)}
          role="professional"
          labels={{
            name: dt("parties.name", "Name"),
            username: dt("parties.username", "Username"),
            businessName: dt("parties.businessName", "Business name"),
            email: dt("parties.email", "Email"),
            phone: dt("parties.phone", "Phone"),
            vat: dt("parties.vat", "VAT number"),
            website: dt("parties.website", "Website"),
            city: dt("parties.city", "City"),
            postalCode: dt("parties.postalCode", "Postal code"),
            country: dt("parties.country", "Country"),
            timeZone: dt("parties.timeZone", "Time zone"),
            customerType: dt("parties.customerType", "Customer type"),
          }}
        />
      </div>

      <DetailCard
        title={dt("overview.provenance", "Record provenance")}
        description={dt("overview.provenanceDescription", "Recorded snapshot values are never replaced by current project settings.")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge tone={snapshotRecorded ? "emerald" : "amber"}>
            {snapshotRecorded
              ? dt("overview.snapshotRecorded", "Booking-time snapshot recorded")
              : dt("overview.snapshotMissing", "Legacy: booking-time snapshot not recorded")}
          </ProvenanceBadge>
          {snapshot?.capturedAt ? (
            <span className="text-xs text-gray-600">
              {dt("overview.capturedAt", "Captured {date}", {
                date: formatInstant(snapshot.capturedAt, intl, displayTimeZone.timeZone) || snapshot.capturedAt,
              })}
            </span>
          ) : null}
          {snapshot?.authority ? (
            <Badge variant="outline" className="text-[10px] capitalize">
              {snapshot.authority.replace(/_/g, " ")}
            </Badge>
          ) : null}
        </div>
        {!snapshotRecorded && liveProject ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">{dt("overview.liveProjectReference", "Current project reference (live)")}</p>
            <p className="mt-0.5">{dt("overview.liveProjectWarning", "This is today's project data and may differ from the original booking. It is not the recorded agreement.")}</p>
            <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <DetailField label={dt("fields.title", "Title")} empty={!liveProject.title}>{liveProject.title}</DetailField>
              <DetailField label={dt("fields.category", "Category")} empty={!liveProject.category}>{categoryName(liveProject.category)}</DetailField>
              <DetailField label={dt("fields.service", "Service")} empty={!liveProject.service}>{serviceName(liveProject.service)}</DetailField>
            </dl>
            {booking.project?._id && tabAvailable("booking") ? (
              <button
                type="button"
                onClick={() => onSelectTab("booking")}
                className="mt-2 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
              >
                {dt("overview.openBookingData", "Open booking data")}
              </button>
            ) : null}
          </div>
        ) : null}
        <NoticeList notices={notices} />
      </DetailCard>

      <AdminReferencesCard links={visibleAdminLinks} />

      <div className="flex flex-wrap gap-2">
        {tabAvailable("booking") ? (
          <button
            type="button"
            onClick={() => onSelectTab("booking")}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {dt("overview.openBookingData", "Booking data")}
          </button>
        ) : null}
        {tabAvailable("quotation") ? (
          <button
            type="button"
            onClick={() => onSelectTab("quotation")}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {dt("tabs.quotation", "Quotation")}
          </button>
        ) : null}
        {tabAvailable("payments") ? (
          <button
            type="button"
            onClick={() => onSelectTab("payments")}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {dt("tabs.payments", "Payments")}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onSelectTab("activity")}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {dt("tabs.activity", "Activity")}
        </button>
      </div>
    </div>
  )
}
