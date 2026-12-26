'use client'

import { apiErrorFromBody } from '@/lib/apiErrors'

import { Suspense } from "react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { useAuth } from "@/contexts/AuthContext"
import { getAuthToken } from "@/lib/utils"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { AlertTriangle, ArrowLeft, CalendarClock, Loader2, RefreshCw, ShieldCheck } from "lucide-react"
import { type WarrantyClaimStatus, STATUS_OPTIONS, STATUS_STYLES } from "@/lib/warrantyClaim"
import { useFormatLocale } from "@/lib/i18n/useFormatLocale"
import { useErrorMessage } from "@/lib/i18n/useErrorMessage"
import { facetCount, readFacetCounts } from "@/lib/dashboardOverview"
import { useCatalogNames } from "@/lib/catalog/catalogNames"

interface ClaimRecord {
  _id: string
  claimNumber: string
  status: WarrantyClaimStatus
  reason: string
  description: string
  createdAt?: string
  booking?: {
    _id: string
    bookingNumber?: string
    status?: string
  } | null
  customer?: {
    _id: string
    name?: string
    email?: string
  } | null
  professional?: {
    _id: string
    name?: string
    email?: string
    username?: string
  } | null
  proposal?: {
    message?: string
    resolveByDate?: string
    proposedScheduleAt?: string
    customerDecision?: "accepted" | "declined"
  }
  evidence?: string[]
  escalation?: {
    reason?: string
    note?: string
    autoEscalated?: boolean
  }
  resolution?: {
    summary?: string
    attachments?: string[]
    resolvedAt?: string
    customerConfirmedAt?: string
    autoClosedAt?: string
  }
  sla?: {
    professionalResponseDueAt?: string
    customerConfirmationDueAt?: string
  }
}


type WarrantyStatusLabelKey =
  | "warranty.status.all"
  | "warranty.status.open"
  | "warranty.status.proposalSent"
  | "warranty.status.proposalAccepted"
  | "warranty.status.resolved"
  | "warranty.status.escalated"
  | "warranty.status.closed"

const WARRANTY_STATUS_KEYS: Record<string, WarrantyStatusLabelKey> = {
  all: "warranty.status.all",
  open: "warranty.status.open",
  proposal_sent: "warranty.status.proposalSent",
  proposal_accepted: "warranty.status.proposalAccepted",
  resolved: "warranty.status.resolved",
  escalated: "warranty.status.escalated",
  closed: "warranty.status.closed",
}

type WarrantyReasonKey =
  | "warranty.reason.defect"
  | "warranty.reason.incompleteWork"
  | "warranty.reason.materialIssue"
  | "warranty.reason.functionalityIssue"
  | "warranty.reason.safetyIssue"
  | "warranty.reason.other"

const WARRANTY_REASON_KEYS: Record<string, WarrantyReasonKey> = {
  defect: "warranty.reason.defect",
  incomplete_work: "warranty.reason.incompleteWork",
  material_issue: "warranty.reason.materialIssue",
  functionality_issue: "warranty.reason.functionalityIssue",
  safety_issue: "warranty.reason.safetyIssue",
  other: "warranty.reason.other",
}

const formatDate = (value: string | undefined, intl: string) => {
  if (!value) return "-"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "-"
  return date.toLocaleDateString(intl)
}

const getClaimAttachments = (claim: ClaimRecord) => [
  ...(Array.isArray(claim.evidence) ? claim.evidence : []),
  ...(Array.isArray(claim.resolution?.attachments) ? claim.resolution.attachments : []),
]

export default function WarrantyClaimsPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-indigo-600" /></div>}>
      <WarrantyClaimsContent />
    </Suspense>
  )
}

function WarrantyClaimsContent() {
  const { user, isAuthenticated, loading } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const t = useTranslations("dashboard")
  const { serviceName } = useCatalogNames()
  const getErrorText = useErrorMessage()
  const { intl } = useFormatLocale()
  const searchSuffix = searchParams.toString() ? `?${searchParams.toString()}` : ""
  const claimIdFromQuery = searchParams.get("claimId") || null
  const statusFromQuery = searchParams.get("status")

  const [claims, setClaims] = useState<ClaimRecord[]>([])
  const [statusFilter, setStatusFilter] = useState<"all" | WarrantyClaimStatus>("all")
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [serviceFilter, setServiceFilter] = useState("all")
  const [services, setServices] = useState<string[]>([])
  // FT2 #10a: per-option counts from the server; null = unknown (no number shown).
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null)
  const [serviceCounts, setServiceCounts] = useState<Record<string, number> | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  // null = unknown (not loaded yet, or the last request failed); never shown as 0.
  const [totalClaims, setTotalClaims] = useState<number | null>(null)
  const [isLoadingClaims, setIsLoadingClaims] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [highlightedClaim, setHighlightedClaim] = useState<ClaimRecord | null>(null)

  const normalizedStatusFromQuery = useMemo(() => {
    if (!statusFromQuery) return null
    if (statusFromQuery === "all") return "all"
    return STATUS_OPTIONS.some((option) => option.value === statusFromQuery)
      ? (statusFromQuery as WarrantyClaimStatus)
      : null
  }, [statusFromQuery])

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push(`/login?redirect=${encodeURIComponent(`/dashboard/warranty-claims${searchSuffix}`)}`)
    }
  }, [isAuthenticated, loading, router, searchSuffix])

  useEffect(() => {
    if (!loading && isAuthenticated && user?.role !== "professional" && user?.role !== "customer") {
      router.push("/dashboard")
    }
  }, [isAuthenticated, loading, router, user?.role])

  useEffect(() => {
    if (claimIdFromQuery) return
    setStatusFilter(normalizedStatusFromQuery ?? "all")
    setPage((currentPage) => (currentPage === 1 ? currentPage : 1))
  }, [claimIdFromQuery, normalizedStatusFromQuery])

  const fetchClaimById = useCallback(async (claimId: string, signal?: AbortSignal) => {
    if (!isAuthenticated || (user?.role !== "professional" && user?.role !== "customer")) return null

    const token = getAuthToken()
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`

    const response = await fetch(
      `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/warranty-claims/${claimId}`,
      { credentials: "include", headers, signal }
    )
    const payload = await response.json()
    const claim = payload.claim || payload.data?.claim
    if (!response.ok || !payload.success || !claim) {
      throw apiErrorFromBody(payload, t("warranty.loadClaimFailed"), { status: response.status })
    }

    return claim as ClaimRecord
  }, [isAuthenticated, user?.role, t])

  useEffect(() => {
    if (!claimIdFromQuery) {
      setHighlightedClaim(null)
      setStatusFilter(normalizedStatusFromQuery ?? "all")
      setPage((currentPage) => (currentPage === 1 ? currentPage : 1))
      return
    }

    const controller = new AbortController()

    ;(async () => {
      try {
        const claim = await fetchClaimById(claimIdFromQuery, controller.signal)
        if (!claim) return

        setHighlightedClaim(claim)
        setPage(1)
        setStatusFilter(claim.status)
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        setStatusFilter(normalizedStatusFromQuery ?? "all")
        setHighlightedClaim(null)
        setError(getErrorText(err, t("warranty.loadClaimFailed")))
      }
    })()

    return () => controller.abort()
  }, [claimIdFromQuery, fetchClaimById, getErrorText, normalizedStatusFromQuery, t])

  // The one in-flight list request. Every entry point (filter effect, Refresh)
  // goes through fetchClaims, which aborts the previous request first, so a
  // slower superseded response can never write rows, totals or the spinner.
  const claimsRequestRef = useRef<AbortController | null>(null)
  const fetchClaims = useCallback(async () => {
    claimsRequestRef.current?.abort()
    const controller = new AbortController()
    claimsRequestRef.current = controller
    const { signal } = controller
    if (!isAuthenticated || (user?.role !== "professional" && user?.role !== "customer")) return
    setIsLoadingClaims(true)
    setError(null)
    try {
      const token = getAuthToken()
      const headers: Record<string, string> = {}
      if (token) headers.Authorization = `Bearer ${token}`

      const params = new URLSearchParams()
      params.set("page", String(page))
      params.set("limit", "20")
      if (statusFilter !== "all") params.set("status", statusFilter)
      if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim())
      if (serviceFilter !== "all") params.set("service", serviceFilter)

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/warranty-claims/my?${params.toString()}`,
        { credentials: "include", headers, signal }
      )
      const payload = await response.json()
      if (signal.aborted) return
      if (!response.ok || !payload.success) {
        throw apiErrorFromBody(payload, t("warranty.loadClaimsFailed"), { status: response.status })
      }

      const data = payload.data || {}
      setStatusCounts(readFacetCounts(data.statusCounts))
      setServiceCounts(readFacetCounts(data.serviceCounts))
      const nextClaims = Array.isArray(data.claims) ? data.claims : []
      // The highlighted claim is only injected when no search/service filter
      // is active: those filters run server-side and may exclude it.
      const hasServerOnlyFilters = Boolean(debouncedSearch.trim()) || serviceFilter !== "all"
      if (highlightedClaim && page === 1 && !hasServerOnlyFilters) {
        const matchesFilter = statusFilter === "all" || highlightedClaim.status === statusFilter
        if (matchesFilter && !nextClaims.some((claim: ClaimRecord) => claim._id === highlightedClaim._id)) {
          setClaims([highlightedClaim, ...nextClaims])
          setTotalClaims(Math.max(data.pagination?.total || 0, nextClaims.length + 1))
          setTotalPages(Math.max(data.pagination?.totalPages || 1, 1))
          return
        }
      }

      setClaims(nextClaims)
      setTotalPages(data.pagination?.totalPages || 1)
      setTotalClaims(data.pagination?.total || 0)
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return
      setClaims([])
      setTotalPages(1)
      setTotalClaims(null)
      setStatusCounts(null)
      setServiceCounts(null)
      setError(getErrorText(err, t("warranty.loadClaimsFailed")))
    } finally {
      // An aborted request was superseded; its replacement owns the flag.
      if (!signal.aborted) setIsLoadingClaims(false)
      if (claimsRequestRef.current === controller) claimsRequestRef.current = null
    }
  }, [highlightedClaim, isAuthenticated, page, statusFilter, debouncedSearch, serviceFilter, user?.role, getErrorText, t])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500)
    return () => clearTimeout(timer)
  }, [search])

  // Service options resolve from the viewer's own bookings facet.
  useEffect(() => {
    if (!isAuthenticated) return
    const loadServices = async () => {
      try {
        const token = getAuthToken()
        const headers: Record<string, string> = {}
        if (token) headers.Authorization = `Bearer ${token}`
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/my-bookings?page=1&limit=1`,
          { credentials: "include", headers },
        )
        const payload = await response.json()
        if (response.ok && payload.success && Array.isArray(payload.distinctServices)) {
          setServices(payload.distinctServices)
        }
      } catch {
        // non-blocking
      }
    }
    void loadServices()
  }, [isAuthenticated])

  useEffect(() => {
    void fetchClaims()
    // A filter change or unmount supersedes whichever request is in flight,
    // including one started by Refresh.
    return () => claimsRequestRef.current?.abort()
  }, [fetchClaims])

  useEffect(() => {
    if (!claimIdFromQuery || claims.length === 0) return

    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(`claim-${claimIdFromQuery}`)
      if (!el) return
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      el.classList.add("ring-2", "ring-sky-400", "ring-offset-2")
      window.setTimeout(() => {
        el.classList.remove("ring-2", "ring-sky-400", "ring-offset-2")
      }, 2200)
    })

    return () => window.cancelAnimationFrame(frame)
  }, [claimIdFromQuery, claims])

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-sky-50 via-indigo-50 to-cyan-50 p-4">
        <div className="max-w-6xl mx-auto pt-20 space-y-4">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-24 rounded-lg" />
          <Skeleton className="h-28 rounded-lg" />
        </div>
      </div>
    )
  }

  if (!isAuthenticated || (user?.role !== "professional" && user?.role !== "customer")) return null

  const isProfessional = user?.role === "professional"

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-indigo-50 to-cyan-50 p-4">
      <div className="max-w-6xl mx-auto pt-20 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-8 w-8 text-sky-600" />
              {t("warranty.title")}
            </h1>
            <p className="text-slate-600">
              {isProfessional ? t("warranty.subtitleProfessional") : t("warranty.subtitleCustomer")}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => router.push("/dashboard")}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              {t("common.back")}
            </Button>
            <Button onClick={() => void fetchClaims()} disabled={isLoadingClaims}>
              {isLoadingClaims ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              {t("common.refresh")}
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle>{t("warranty.queueTitle")}</CardTitle>
                {totalClaims != null && !isLoadingClaims && (
                  <CardDescription>{t("warranty.totalClaims", { count: totalClaims })}</CardDescription>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  aria-label={t("warranty.search")}
                  placeholder={t("warranty.search")}
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                  className="w-full sm:w-64"
                />
                <Select
                  value={serviceFilter}
                  onValueChange={(value) => { setPage(1); setServiceFilter(value) }}
                >
                  <SelectTrigger className="w-full md:w-[180px]">
                    <SelectValue placeholder={t("warranty.filterService")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("warranty.allServices")}</SelectItem>
                    {services.map((svc) => (
                      <SelectItem key={svc} value={svc}>{serviceCounts ? `${serviceName(svc)} (${facetCount(serviceCounts, svc)})` : serviceName(svc)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={statusFilter}
                  onValueChange={(value) => {
                    setPage(1)
                    setStatusFilter(value as "all" | WarrantyClaimStatus)
                  }}
                >
                  <SelectTrigger className="w-full md:w-[220px]">
                    <SelectValue placeholder={t("common.filterStatus")} />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(WARRANTY_STATUS_KEYS[option.value] ?? "warranty.status.all")}
                        {option.value !== "all" && statusCounts ? ` (${facetCount(statusCounts, option.value)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error && <p role="alert" className="text-sm text-rose-600 mt-2">{error}</p>}
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoadingClaims ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-32 rounded-lg" />
                ))}
              </div>
            ) : !error && claims.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-slate-500">
                {t("warranty.empty")}
              </div>
            ) : (
              <div className="space-y-3">
                {claims.map((claim) => {
                  const attachments = getClaimAttachments(claim)
                  const statusKey = WARRANTY_STATUS_KEYS[claim.status]
                  const reasonKey = WARRANTY_REASON_KEYS[claim.reason]

                  return (
                  <div id={`claim-${claim._id}`} key={claim._id} className="rounded-lg border bg-white p-4 space-y-3 transition-shadow">
                    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{claim.claimNumber}</p>
                        <p className="text-xs text-slate-600">
                          {reasonKey ? t(reasonKey) : claim.reason} · {t("warranty.opened", { date: formatDate(claim.createdAt, intl) })}
                        </p>
                      </div>
                      <Badge variant="outline" className={STATUS_STYLES[claim.status]}>
                        {statusKey ? t(statusKey) : claim.status.replace(/_/g, " ")}
                      </Badge>
                    </div>

                    <p className="text-sm text-slate-700 whitespace-pre-line">{claim.description}</p>

                    <div className="grid md:grid-cols-3 gap-3 text-xs text-slate-600">
                      <div>
                        <p className="font-medium text-slate-800">{t("warranty.booking")}</p>
                        <p>{claim.booking?.bookingNumber || claim.booking?._id || "-"}</p>
                      </div>
                      <div>
                        <p className="font-medium text-slate-800">{isProfessional ? t("warranty.customer") : t("warranty.professional")}</p>
                        <p>
                          {isProfessional
                            ? (claim.customer?.name || claim.customer?.email || "-")
                            : (claim.professional?.username ||
                              claim.professional?.name ||
                              claim.professional?.email ||
                              "-")}
                        </p>
                      </div>
                      <div>
                        <p className="font-medium text-slate-800">{isProfessional ? t("warranty.responseSla") : t("warranty.confirmationSla")}</p>
                        <p>{formatDate(isProfessional ? claim.sla?.professionalResponseDueAt : claim.sla?.customerConfirmationDueAt, intl)}</p>
                      </div>
                    </div>

                    {claim.proposal?.message && (
                      <div className="rounded-md border bg-sky-50 px-3 py-2 text-xs text-sky-800">
                        {t("warranty.resolveProposal", { message: claim.proposal.message })}
                        {(claim.proposal.resolveByDate || claim.proposal.proposedScheduleAt) && (
                          <div className="mt-1 text-sky-700">
                            {t("warranty.resolveDate", { date: formatDate(claim.proposal.resolveByDate || claim.proposal.proposedScheduleAt, intl) })}
                          </div>
                        )}
                      </div>
                    )}
                    {attachments.length > 0 && (
                      <div className="rounded-md border bg-white px-3 py-2 text-xs text-slate-700">
                        <p className="mb-2 font-medium text-slate-800">{t("warranty.attachments")}</p>
                        <div className="space-y-1">
                          {attachments.map((attachment, index) => (
                            <a
                              key={`${attachment}-${index}`}
                              href={attachment}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="block text-indigo-700 hover:underline"
                            >
                              {t("warranty.openAttachment", { index: index + 1 })}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                    {claim.resolution?.summary && (
                      <div className="rounded-md border bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                        {t("warranty.resolution", { summary: claim.resolution.summary })}
                      </div>
                    )}
                    {claim.escalation?.reason && (
                      <div className="rounded-md border bg-rose-50 px-3 py-2 text-xs text-rose-800">
                        {claim.escalation.note
                          ? t("warranty.escalatedWithNote", { reason: claim.escalation.reason, note: claim.escalation.note })
                          : t("warranty.escalated", { reason: claim.escalation.reason })}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {claim.booking?._id && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => router.push(`/bookings/${claim.booking?._id}`)}
                        >
                          <CalendarClock className="h-3.5 w-3.5 mr-1" />
                          {t("warranty.openBooking")}
                        </Button>
                      )}
                      {claim.status === "open" && (
                        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                          {isProfessional ? t("warranty.hints.openProfessional") : t("warranty.hints.openCustomer")}
                        </span>
                      )}
                      {claim.status === "proposal_accepted" && (
                        <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] text-violet-700">
                          {isProfessional ? t("warranty.hints.acceptedProfessional") : t("warranty.hints.acceptedCustomer")}
                        </span>
                      )}
                      {claim.status === "resolved" && (
                        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] text-emerald-700">
                          {isProfessional ? t("warranty.hints.resolvedProfessional") : t("warranty.hints.resolvedCustomer")}
                        </span>
                      )}
                      {claim.status === "escalated" && (
                        <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                          {t("warranty.hints.escalated")}
                        </span>
                      )}
                    </div>
                  </div>
                  )
                })}
              </div>
            )}

            {!isLoadingClaims && totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="outline"
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  disabled={page <= 1}
                >
                  {t("common.previous")}
                </Button>
                <p className="text-sm text-slate-600">
                  {t("common.pageOf", { page, total: totalPages })}
                </p>
                <Button
                  variant="outline"
                  onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={page >= totalPages}
                >
                  {t("common.next")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-sky-100 bg-sky-50/40">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-sky-600" />
              {t("warranty.guidance.title")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-700 space-y-1">
            {isProfessional ? (
              <>
                <p>{t("warranty.guidance.professional1")}</p>
                <p>{t("warranty.guidance.professional2")}</p>
              </>
            ) : (
              <>
                <p>{t("warranty.guidance.customer1")}</p>
                <p>{t("warranty.guidance.customer2")}</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
