"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import type { ProfessionalData } from "@/lib/server/publicEntities"
import { useParams, useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { useAuth } from "@/contexts/AuthContext"
import {
  Star,
  MapPin,
  Calendar,
  Globe,
  Loader2,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Euro,
  ArrowLeft,
  CheckCircle,
  Quote,
  TrendingUp,
  Shield,
  Search,
  X,
  EyeOff,
} from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { getAuthToken } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"
import Link from "next/link"
import StartChatButton from "@/components/chat/StartChatButton"
import FavoriteButton from "@/components/favorites/FavoriteButton"
import { useFavoriteStatus } from "@/hooks/useFavoriteStatus"
import { useCurrency } from "@/contexts/CurrencyContext"
import { CurrencySymbol } from "@/components/currency/CurrencySymbol"
import { useFormatLocale } from "@/lib/i18n/useFormatLocale"
import { useErrorMessage } from "@/lib/i18n/useErrorMessage"
import { useCatalogNames } from "@/lib/catalog/catalogNames"

interface ReviewData {
  _id: string
  customerReview: {
    communicationLevel: number
    valueOfDelivery: number
    qualityOfService: number
    comment?: string
    images?: string[]
    reviewedAt: string
    reply?: {
      comment: string
      repliedAt: string
    }
  }
  customer: {
    _id: string
    name?: string
    profileImage?: string
  }
  project?: {
    _id: string
    title: string
  }
}

interface RatingsSummary {
  overallAverage: number
  avgCommunication: number
  avgValueOfDelivery: number
  avgQualityOfService: number
  totalReviews: number
}

function StarDisplay({ rating, size = "sm" }: { rating: number; size?: "sm" | "md" | "lg" }) {
  const sizeClass = size === "lg" ? "h-6 w-6" : size === "md" ? "h-5 w-5" : "h-4 w-4"
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${sizeClass} ${
            star <= Math.round(rating)
              ? "fill-yellow-400 text-yellow-400"
              : star - 0.5 <= rating
              ? "fill-yellow-200 text-yellow-400"
              : "text-gray-200"
          }`}
        />
      ))}
    </div>
  )
}

function RatingBar({ label, value, icon }: { label: string; value: number; icon?: React.ReactNode }) {
  const clamped = Math.min(5, Math.max(0, value))
  const percentage = (clamped / 5) * 100
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-gray-600 flex items-center gap-1.5">
          {icon}
          {label}
        </span>
        <span className="text-sm font-semibold text-gray-800">{clamped.toFixed(1)}</span>
      </div>
      <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{
            width: `${percentage}%`,
            background: percentage >= 80
              ? "linear-gradient(90deg, #facc15, #f59e0b)"
              : percentage >= 60
              ? "linear-gradient(90deg, #fbbf24, #f59e0b)"
              : "linear-gradient(90deg, #fb923c, #f97316)",
          }}
        />
      </div>
    </div>
  )
}

function RatingScoreBadge({ rating, totalReviews }: { rating: number; totalReviews: number }) {
  const t = useTranslations("professionalProfile")
  return (
    <div className="flex flex-col items-center gap-2 p-6 rounded-2xl bg-gradient-to-br from-yellow-50 to-amber-50 border border-yellow-100">
      <div className="text-5xl font-bold text-gray-900 tracking-tight">{rating.toFixed(1)}</div>
      <StarDisplay rating={rating} size="lg" />
      <p className="text-sm text-gray-500 font-medium">
        {t("page.reviewCount", { count: totalReviews })}
      </p>
    </div>
  )
}

/** The review query the list shows. The latest request's query is what a refresh reloads. */
interface ReviewQuery {
  page: number
  search: string
  rating: number | null
  projectId: string
}

export interface ProfessionalProfileViewProps {
  /** Public profile loaded on the server by the route. Null: the client fetches it with the reviews. */
  initialProfessional: ProfessionalData | null
}

export default function ProfessionalProfileView({ initialProfessional }: ProfessionalProfileViewProps) {
  const params = useParams()
  const router = useRouter()
  const t = useTranslations("professionalProfile")
  const { serviceName } = useCatalogNames()
  const getErrorText = useErrorMessage()
  const { formatPrice } = useCurrency()
  const { intl } = useFormatLocale()
  const professionalId = params?.id as string
  const { user, loading: authLoading } = useAuth()

  const [professional, setProfessional] = useState<ProfessionalData | null>(initialProfessional)
  const [reviews, setReviews] = useState<ReviewData[]>([])
  const [ratingsSummary, setRatingsSummary] = useState<RatingsSummary | null>(null)
  // Full-page skeleton only while the profile itself is unknown (the server could not load it).
  const [loading, setLoading] = useState(initialProfessional === null)
  // Reviews load on the client after mount. Until the first load, show a placeholder, not "no reviews yet".
  const [reviewsReady, setReviewsReady] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Reply state
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState("")
  const [submittingReply, setSubmittingReply] = useState(false)

  // Filter state
  const [reviewSearch, setReviewSearch] = useState("")
  const [reviewRatingFilter, setReviewRatingFilter] = useState<number | null>(null)
  const [reviewProjectFilter, setReviewProjectFilter] = useState("")
  const [hidingReview, setHidingReview] = useState<string | null>(null)
  const [projectOptions, setProjectOptions] = useState<Array<{ _id: string; title: string }>>([])
  // Profile lookup failed for a reason other than "not found" (429, 5xx, network): show a retry state.
  const [profileUnavailable, setProfileUnavailable] = useState(false)
  // Latest request and its query. An older response is ignored, and a refresh after a reply or a
  // hide reloads the filters the user sees now, not the ones captured when the request began.
  const latestRequestRef = useRef(0)
  const latestQueryRef = useRef<ReviewQuery>({ page: 1, search: "", rating: null, projectId: "" })

  const isOwner = user?._id === professionalId && user?.role === "professional"
  const isAdmin = user?.role === "admin"

  const [favoriteCount, setFavoriteCount] = useState<number | undefined>(undefined)
  const favoriteIds = professionalId ? [professionalId] : []
  const favoriteMap = useFavoriteStatus("professional", favoriteIds)
  const isFavorited = professionalId ? Boolean(favoriteMap[professionalId]) : false

  useEffect(() => {
    if (authLoading) return
    if (!professionalId) return
    if (isOwner) return
    fetch(
      `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/public/professionals/${professionalId}/view`,
      { method: 'POST', credentials: 'include' }
    ).catch(() => { /* best-effort, silent */ })
  }, [authLoading, professionalId, isOwner])

  useEffect(() => {
    if (!professionalId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/public/professionals/${professionalId}/favorites-count`
        )
        const json = await res.json()
        if (!cancelled && res.ok && json?.success) {
          setFavoriteCount(json.data.count)
        }
      } catch {
        // noop
      }
    })()
    return () => { cancelled = true }
  }, [professionalId])

  const loadReviews = useCallback(async (query: ReviewQuery, signal?: AbortSignal) => {
    const requestId = ++latestRequestRef.current
    latestQueryRef.current = query
    const isLatest = () => requestId === latestRequestRef.current && !signal?.aborted
    try {
      const params = new URLSearchParams({ page: String(query.page), limit: "10" })
      if (query.search.trim()) params.set("search", query.search.trim())
      if (query.rating) params.set("rating", String(query.rating))
      if (query.projectId) params.set("projectId", query.projectId)
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/public/professionals/${professionalId}/reviews?${params}`,
        { signal }
      )
      const data = await res.json()
      if (!isLatest()) return
      if (!res.ok || !data.success) {
        toast.error(getErrorText(data, t("toast.loadFailed")))
        // 404: the profile is gone or no longer public. Other failures (429, 5xx) keep the
        // profile the server already rendered; only the reviews are cleared.
        if (res.status === 404) {
          setProfessional(null)
          setProfileUnavailable(false)
        } else {
          setProfileUnavailable(true)
        }
        setReviews([])
        setRatingsSummary(null)
        setTotalPages(1)
        return
      }
      setProfileUnavailable(false)
      setProfessional(data.data.professional)
      setReviews(data.data.reviews)
      setRatingsSummary(data.data.ratingsSummary)
      setTotalPages(data.data.pagination.totalPages)
      if (data.data.projects) setProjectOptions(data.data.projects)
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return
      if (!isLatest()) return
      toast.error(t("toast.loadFailed"))
      setProfileUnavailable(true)
    } finally {
      // Only the latest request decides the loaded state; a superseded one must not mark the list ready.
      if (isLatest()) {
        setLoading(false)
        setReviewsReady(true)
      }
    }
  }, [professionalId, getErrorText, t])

  useEffect(() => {
    if (!professionalId) return
    const controller = new AbortController()
    loadReviews(
      { page, search: reviewSearch, rating: reviewRatingFilter, projectId: reviewProjectFilter },
      controller.signal
    )
    return () => { controller.abort() }
  }, [professionalId, page, reviewSearch, reviewRatingFilter, reviewProjectFilter, loadReviews])

  const handleReply = async (bookingId: string) => {
    if (!replyText.trim()) {
      toast.error(t("toast.replyRequired"))
      return
    }

    setSubmittingReply(true)
    try {
      const token = getAuthToken()
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${bookingId}/customer-review/reply`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ comment: replyText.trim() }),
        }
      )
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success(t("toast.replyPosted"))
        setReplyingTo(null)
        setReplyText("")
        loadReviews(latestQueryRef.current)
      } else {
        toast.error(getErrorText(data, t("toast.replyFailed")))
      }
    } catch {
      toast.error(t("toast.replyFailed"))
    } finally {
      setSubmittingReply(false)
    }
  }

  const handleHideReview = async (bookingId: string) => {
    setHidingReview(bookingId)
    try {
      const token = getAuthToken()
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/admin/reviews/${bookingId}/hide`,
        {
          method: "PUT",
          credentials: "include",
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      )
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success(t("toast.reviewHidden"))
        loadReviews(latestQueryRef.current)
      } else {
        toast.error(getErrorText(data, t("toast.reviewHideFailed")))
      }
    } catch {
      toast.error(t("toast.reviewHideFailed"))
    } finally {
      setHidingReview(null)
    }
  }

  // projectOptions is populated from the API (stable, unpaginated list)

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-12">
          {/* Hero skeleton */}
          <div className="rounded-2xl bg-white border border-gray-100 shadow-sm p-8">
            <div className="space-y-3">
              <Skeleton className="h-8 w-56" />
              <Skeleton className="h-4 w-72" />
              <div className="flex gap-2">
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-6 w-24 rounded-full" />
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            </div>
          </div>
          {/* Content skeleton */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
            <div className="space-y-4">
              <Skeleton className="h-48 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
            <div className="lg:col-span-2 space-y-4">
              {[1, 2, 3].map(i => (
                <Skeleton key={i} className="h-36 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!professional) {
    if (profileUnavailable) {
      // A failed lookup is not a missing profile: offer a retry instead of a 404 message.
      return (
        <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white flex items-center justify-center">
          <div className="text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto">
              <MessageSquare className="h-7 w-7 text-gray-400" />
            </div>
            <h2 className="text-xl font-semibold text-gray-800">{t("page.unavailableTitle")}</h2>
            <p className="text-gray-500 text-sm">{t("page.unavailableDescription")}</p>
            <Button
              variant="outline"
              onClick={() => {
                setLoading(true)
                loadReviews(latestQueryRef.current)
              }}
            >
              {t("page.retry")}
            </Button>
          </div>
        </div>
      )
    }
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto">
            <MessageSquare className="h-7 w-7 text-gray-400" />
          </div>
          <h2 className="text-xl font-semibold text-gray-800">{t("page.notFoundTitle")}</h2>
          <p className="text-gray-500 text-sm">{t("page.notFoundDescription")}</p>
          <Button variant="outline" onClick={() => router.push("/search")}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t("page.backToSearch")}
          </Button>
        </div>
      </div>
    )
  }

  const name = professional.username || professional.name || t("page.professionalFallback")
  const personalName: string | null = professional.username && professional.name && professional.name !== professional.username ? professional.name : null
  const location = [professional.businessInfo?.city, professional.businessInfo?.country].filter(Boolean).join(", ")
  const memberSince = professional.createdAt
    ? new Date(professional.createdAt).toLocaleDateString(intl, { month: "long", year: "numeric" })
    : null
  const hasReviews = ratingsSummary && ratingsSummary.totalReviews > 0
  // Pending: the first response has not arrived. A completed summary with no reviews is different.
  const ratingsPending = !reviewsReady && ratingsSummary === null

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-16">

        {/* Back button */}
        <Button
          variant="ghost"
          size="sm"
          className="mb-4 text-gray-500 hover:text-gray-700 -ml-2"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          {t("page.back")}
        </Button>

        {/* Hero Card */}
        <div className="relative rounded-2xl bg-white border border-gray-100 shadow-sm overflow-hidden mb-8">
          <div className="px-6 sm:px-8 py-8">
            <div className="flex flex-col sm:flex-row items-start gap-5">
              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 truncate">{name}</h1>
                      <CheckCircle className="h-5 w-5 text-blue-500 shrink-0" />
                    </div>

                    {personalName && (
                      <p className="text-sm text-gray-500 mt-0.5">{personalName}</p>
                    )}

                    {professional.businessInfo?.description && (
                      <p className="text-gray-600 mt-2 text-sm leading-relaxed max-w-2xl line-clamp-3">
                        {professional.businessInfo.description}
                      </p>
                    )}

                    {/* Meta info */}
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-sm text-gray-500">
                      {location && (
                        <span className="flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-gray-400" />
                          {location}
                        </span>
                      )}
                      {memberSince && (
                        <span className="flex items-center gap-1.5">
                          <Calendar className="h-4 w-4 text-gray-400" />
                          {t("page.since", { date: memberSince })}
                        </span>
                      )}
                      {professional.hourlyRate && (
                        <span className="flex items-center gap-1.5 font-medium text-gray-700">
                          <CurrencySymbol className="h-4 w-4 text-gray-400" />
                          {t("page.perHour", { price: formatPrice(professional.hourlyRate) })}
                        </span>
                      )}
                      {professional.businessInfo?.website && (() => {
                        try {
                          const url = new URL(professional.businessInfo!.website!)
                          if (url.protocol !== "http:" && url.protocol !== "https:") return null
                          return (
                            <a
                              href={url.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 text-indigo-600 hover:text-indigo-700 hover:underline"
                            >
                              <Globe className="h-4 w-4" />
                              {t("page.website")}
                            </a>
                          )
                        } catch {
                          return null
                        }
                      })()}
                    </div>

                    {/* Service categories */}
                    {professional.serviceCategories && professional.serviceCategories.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-4">
                        {professional.serviceCategories.map((cat) => (
                          <Badge key={cat} variant="secondary" className="text-xs font-medium px-3 py-1 bg-indigo-50 text-indigo-700 border-indigo-100">
                            {serviceName(cat)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Action buttons */}
                  {!isOwner && (
                    <div className="shrink-0 flex flex-col gap-2 sm:items-end">
                      <StartChatButton
                        professionalId={professional._id}
                        label={t("page.sendMessage")}
                        variant="default"
                        size="default"
                      />
                      <FavoriteButton
                        targetType="professional"
                        targetId={professional._id}
                        initialFavorited={isFavorited}
                        initialCount={favoriteCount}
                        showCount
                        size="md"
                        stopPropagation={false}
                        onToggled={(_, c) => setFavoriteCount(c)}
                      />
                    </div>
                  )}

                  {isOwner && (
                    <Badge variant="secondary" className="text-xs">
                      <Shield className="h-3 w-3 mr-1" />
                      {t("page.yourProfile")}
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

          {/* Left Sidebar */}
          <div className="space-y-6">

            {/* Rating Overview Card */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-indigo-500" />
                  {t("page.ratingOverview")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {ratingsPending ? (
                  <div className="space-y-4" aria-busy="true">
                    <Skeleton className="h-12 w-40" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-5/6" />
                    <Skeleton className="h-3 w-4/6" />
                  </div>
                ) : hasReviews ? (
                  <>
                    <RatingScoreBadge
                      rating={ratingsSummary!.overallAverage}
                      totalReviews={ratingsSummary!.totalReviews}
                    />
                    <div className="space-y-4 pt-2">
                      <RatingBar
                        label={t("page.communication")}
                        value={ratingsSummary!.avgCommunication}
                        icon={<MessageSquare className="h-3.5 w-3.5 text-gray-400" />}
                      />
                      <RatingBar
                        label={t("page.valueOfDelivery")}
                        value={ratingsSummary!.avgValueOfDelivery}
                        icon={<Euro className="h-3.5 w-3.5 text-gray-400" />}
                      />
                      <RatingBar
                        label={t("page.qualityOfService")}
                        value={ratingsSummary!.avgQualityOfService}
                        icon={<Star className="h-3.5 w-3.5 text-gray-400" />}
                      />
                    </div>
                  </>
                ) : (
                  <div className="text-center py-8">
                    <div className="w-12 h-12 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-3">
                      <Star className="h-5 w-5 text-gray-300" />
                    </div>
                    <p className="text-sm text-gray-400">{t("page.noReviewsYet")}</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Quick Info Card */}
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Shield className="h-4 w-4 text-green-500" />
                  {t("page.verifiedProfessional")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 text-sm">
                  <div className="flex items-center gap-2.5 text-gray-600">
                    <CheckCircle className="h-4 w-4 text-green-500 shrink-0" />
                    <span>{t("page.identityVerified")}</span>
                  </div>
                  <div className="flex items-center gap-2.5 text-gray-600">
                    <CheckCircle className="h-4 w-4 text-green-500 shrink-0" />
                    <span>{t("page.professionalApproved")}</span>
                  </div>
                  {hasReviews && (
                    <div className="flex items-center gap-2.5 text-gray-600">
                      <CheckCircle className="h-4 w-4 text-green-500 shrink-0" />
                      <span>{t("page.verifiedReviews", { count: ratingsSummary!.totalReviews })}</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right Content — Reviews */}
          <div className="lg:col-span-2">
            <Card className="border-0 shadow-sm">
              <CardHeader className="border-b border-gray-50">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg font-semibold flex items-center gap-2">
                    <Quote className="h-5 w-5 text-indigo-500" />
                    {t("page.customerReviews")}
                    {hasReviews && (
                      <Badge variant="secondary" className="ml-1 text-xs font-medium">
                        {ratingsSummary!.totalReviews}
                      </Badge>
                    )}
                  </CardTitle>
                </div>

                {/* Search and filter controls */}
                <div className="flex flex-col gap-2 mt-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        placeholder={t("page.searchReviews")}
                        value={reviewSearch}
                        onChange={(e) => { setReviewSearch(e.target.value); setPage(1) }}
                        className="pl-9 h-9 text-sm"
                      />
                    </div>
                    {(projectOptions.length > 1 || reviewProjectFilter) && (
                      <select
                        aria-label={t("page.filterByProject")}
                        value={reviewProjectFilter}
                        onChange={(e) => { setReviewProjectFilter(e.target.value); setPage(1) }}
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">{t("page.allProjects")}</option>
                        {projectOptions.map((p) => (
                          <option key={p._id} value={p._id}>{p.title}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="flex gap-1 flex-wrap">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Button
                        key={star}
                        variant={reviewRatingFilter === star ? "default" : "outline"}
                        size="sm"
                        className="h-8 px-2 text-xs"
                        onClick={() => { setReviewRatingFilter(reviewRatingFilter === star ? null : star); setPage(1) }}
                      >
                        {star} <Star className="h-3 w-3 ml-0.5 fill-current" />
                      </Button>
                    ))}
                    {(reviewRatingFilter || reviewSearch || reviewProjectFilter) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-xs"
                        onClick={() => { setReviewRatingFilter(null); setReviewSearch(""); setReviewProjectFilter(""); setPage(1) }}
                      >
                        <X className="h-3 w-3 mr-1" /> {t("page.clear")}
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {!reviewsReady ? (
                  <div className="space-y-4 p-6">
                    {[1, 2].map((i) => (
                      <Skeleton key={i} className="h-24 w-full rounded-xl" />
                    ))}
                  </div>
                ) : reviews.length === 0 ? (
                  <div className="text-center py-16">
                    <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-4">
                      <MessageSquare className="h-7 w-7 text-gray-300" />
                    </div>
                    <h3 className="text-base font-medium text-gray-700">{t("page.noReviewsYet")}</h3>
                    <p className="text-sm text-gray-400 mt-1 max-w-sm mx-auto">
                      {t("page.reviewsEmptyDescription")}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-50">
                    {reviews.map((review) => {
                      const cr = review.customerReview
                      const avg = Math.round(((cr.communicationLevel + cr.valueOfDelivery + cr.qualityOfService) / 3) * 10) / 10

                      return (
                        <div key={review._id} className="p-6 hover:bg-gray-50/50 transition-colors">
                          {/* Reviewer info */}
                          <div className="flex items-start gap-4">
                            <Avatar className="h-10 w-10 shrink-0">
                              {review.customer?.profileImage ? (
                                <AvatarImage src={review.customer.profileImage} alt={review.customer.name || t("page.userFallback")} />
                              ) : null}
                              <AvatarFallback className="bg-gradient-to-br from-blue-100 to-indigo-100 text-indigo-600 text-sm font-semibold">
                                {(review.customer?.name || t("page.userFallback")).charAt(0).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>

                            <div className="flex-1 min-w-0">
                              {/* Name and date row */}
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-gray-900">
                                  {review.customer?.name || t("page.anonymous")}
                                </span>
                                <span className="text-xs text-gray-400 shrink-0">
                                  {new Date(cr.reviewedAt).toLocaleDateString(intl, {
                                    year: "numeric",
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </span>
                              </div>

                              {/* Stars and avg */}
                              <div className="flex items-center gap-2 mt-1">
                                <StarDisplay rating={avg} size="sm" />
                                <span className="text-sm font-medium text-gray-700">{avg.toFixed(1)}</span>
                              </div>

                              {/* Project link */}
                              {review.project && (
                                <Link
                                  href={`/projects/${review.project._id}`}
                                  className="inline-flex items-center text-xs text-indigo-600 hover:underline mt-1"
                                >
                                  {t("page.projectLink", { title: review.project.title })}
                                </Link>
                              )}

                              {/* Category breakdown pills */}
                              <div className="flex flex-wrap gap-2 mt-2">
                                <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                                  {t("page.ratingOutOfFive", { label: t("page.communication"), value: cr.communicationLevel })}
                                </span>
                                <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700">
                                  {t("page.ratingOutOfFive", { label: t("page.valueOfDelivery"), value: cr.valueOfDelivery })}
                                </span>
                                <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-purple-50 text-purple-700">
                                  {t("page.ratingOutOfFive", { label: t("page.qualityOfService"), value: cr.qualityOfService })}
                                </span>
                              </div>

                              {/* Comment */}
                              {cr.comment && (
                                <p className="text-sm text-gray-700 mt-3 leading-relaxed">{cr.comment}</p>
                              )}

                              {/* Review images */}
                              {cr.images && cr.images.length > 0 && (
                                <div className="flex gap-2 mt-2">
                                  {cr.images.map((img, idx) => (
                                    <a key={idx} href={img} target="_blank" rel="noopener noreferrer">
                                      <img src={img} alt={t("page.reviewImageAlt", { index: idx + 1 })} className="h-20 w-20 object-cover rounded-md border border-gray-200 hover:opacity-80 transition-opacity" />
                                    </a>
                                  ))}
                                </div>
                              )}

                              {/* Professional&apos;s reply */}
                              {cr.reply?.comment && (
                                <div className="mt-4 rounded-xl bg-indigo-50/70 border border-indigo-100 p-4">
                                  <div className="flex items-center gap-2 mb-2">
                                    <div className="w-6 h-6 rounded-full bg-indigo-500 flex items-center justify-center">
                                      <MessageSquare className="h-3 w-3 text-white" />
                                    </div>
                                    <span className="text-xs font-semibold text-indigo-700">
                                      {t("page.professionalResponse")}
                                    </span>
                                    {cr.reply.repliedAt && (
                                      <span className="text-xs text-indigo-400">
                                        {new Date(cr.reply.repliedAt).toLocaleDateString(intl, {
                                          year: "numeric",
                                          month: "short",
                                          day: "numeric",
                                        })}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm text-gray-700 leading-relaxed">{cr.reply.comment}</p>
                                </div>
                              )}

                              {/* Admin hide button */}
                              {isAdmin && (
                                <div className="mt-2">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-red-600 hover:text-red-700 hover:bg-red-50 -ml-2 text-xs"
                                    disabled={hidingReview === review._id}
                                    onClick={() => handleHideReview(review._id)}
                                  >
                                    {hidingReview === review._id ? (
                                      <Loader2 className="h-3 w-3 animate-spin mr-1" />
                                    ) : (
                                      <EyeOff className="h-3 w-3 mr-1" />
                                    )}
                                    {t("page.hideReview")}
                                  </Button>
                                </div>
                              )}

                              {/* Reply button for owner */}
                              {isOwner && !cr.reply?.comment && (
                                <div className="mt-3">
                                  {replyingTo === review._id ? (
                                    <div className="space-y-3 rounded-xl bg-white border border-gray-200 p-4">
                                      <Textarea
                                        placeholder={t("page.replyPlaceholder")}
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        maxLength={1000}
                                        rows={3}
                                        className="text-sm resize-none"
                                      />
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs text-gray-400">
                                          {t("page.replyCharacterCount", { count: replyText.length })}
                                        </span>
                                        <div className="flex gap-2">
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => {
                                              setReplyingTo(null)
                                              setReplyText("")
                                            }}
                                            disabled={submittingReply}
                                          >
                                            {t("page.cancel")}
                                          </Button>
                                          <Button
                                            size="sm"
                                            onClick={() => handleReply(review._id)}
                                            disabled={submittingReply || !replyText.trim()}
                                          >
                                            {submittingReply ? (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                                            ) : (
                                              <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                                            )}
                                            {t("page.postReply")}
                                          </Button>
                                        </div>
                                      </div>
                                    </div>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 -ml-2"
                                      onClick={() => setReplyingTo(review._id)}
                                    >
                                      <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                                      {t("page.replyToReview")}
                                    </Button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-3 py-6 border-t border-gray-50">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                      aria-label={t("page.previousPage")}
                      className="rounded-lg"
                    >
                      <ChevronLeft className="h-4 w-4 mr-1" />
                      {t("page.previous")}
                    </Button>
                    <span className="text-sm text-gray-500 font-medium">
                      {t("page.pageOf", { page, totalPages })}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      aria-label={t("page.nextPage")}
                      className="rounded-lg"
                    >
                      {t("page.next")}
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
