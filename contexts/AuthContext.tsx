'use client'
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useVisiblePathname } from '@/hooks/useVisiblePathname'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { getAuthToken, setAuthToken } from '@/lib/utils'
import { useErrorMessage } from '@/lib/i18n/useErrorMessage'
import type { AdminPermission, AdminRole } from '@/lib/adminRbac'
import { projectWizardStripeRedirect } from '@/lib/projectEditorAccess'
import { PENDING_FAVORITE_KEY, LEGACY_PENDING_FAVORITE_KEY } from '@/lib/constants/favorites'
import { getMigratedItem, removeMigratedItem } from '@/lib/storageMigration'
import { pruneAnonymizeRecoveryStorageForLogout } from '@/lib/anonymizeRecoveryStorage'
import { resolvePostAuthRedirect } from '@/lib/auth/redirectResolver'
import { clearAllCheckoutDrafts } from '@/lib/booking/checkoutDraft'
import {
  getAllowedRoles,
  hasRoleAccess,
  isAuthRoute,
  isProfessionalOnboardingRoute,
  isProtectedRoute,
  isPublicRoute,
} from '@/lib/auth/routeAccess'

interface User {
  _id: string
  name: string
  email: string
  marketingLocale?: string
  timeZone?: string
  phone: string
  role: 'admin' | 'visitor' | 'customer' | 'professional' | 'employee'
  adminRole?: AdminRole
  adminPermissions?: AdminPermission[]
  adminAccessLevels?: Partial<Record<string, 'write' | 'read' | 'none'>>
  adminPermissionLevels?: Partial<Record<string, 'write' | 'read' | 'none'>>
  supportAccessLevel?: 'write' | 'read' | 'none'
  isEmailVerified: boolean
  isPhoneVerified: boolean
  vatNumber?: string
  isVatVerified?: boolean
  idProofUrl?: string
  idProofFileName?: string
  idProofUploadedAt?: string
  isIdVerified?: boolean
  idCountryOfIssue?: string
  idExpirationDate?: string
  pendingIdChanges?: {
    field: string
    oldValue: string
    newValue: string
  }[]
  username?: string
  professionalStatus?: 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended'
  approvedBy?: string
  approvedAt?: string
  rejectionReason?: string
  businessInfo?: {
    companyName?: string
    description?: string
    website?: string
    address?: string
    city?: string
    country?: string
    postalCode?: string
    timezone?: string
  }
  hourlyRate?: number
  currency?: string
  serviceCategories?: string[]
  availability?: {
    monday?: { available: boolean; startTime?: string; endTime?: string }
    tuesday?: { available: boolean; startTime?: string; endTime?: string }
    wednesday?: { available: boolean; startTime?: string; endTime?: string }
    thursday?: { available: boolean; startTime?: string; endTime?: string }
    friday?: { available: boolean; startTime?: string; endTime?: string }
    saturday?: { available: boolean; startTime?: string; endTime?: string }
    sunday?: { available: boolean; startTime?: string; endTime?: string }
  }
  blockedDates?: {
    date: string;
    reason?: string;
  }[]
  blockedRanges?: {
    startDate: string;
    endDate: string;
    reason?: string;
  }[]
  // Company availability
  companyAvailability?: {
    monday?: { available: boolean; startTime?: string; endTime?: string }
    tuesday?: { available: boolean; startTime?: string; endTime?: string }
    wednesday?: { available: boolean; startTime?: string; endTime?: string }
    thursday?: { available: boolean; startTime?: string; endTime?: string }
    friday?: { available: boolean; startTime?: string; endTime?: string }
    saturday?: { available: boolean; startTime?: string; endTime?: string }
    sunday?: { available: boolean; startTime?: string; endTime?: string }
  }
  companyBlockedDates?: {
    date: string;
    reason?: string;
    isHoliday?: boolean;
  }[]
  companyBlockedRanges?: {
    startDate: string;
    endDate: string;
    reason?: string;
    isHoliday?: boolean;
  }[]
  location?: {
    type: 'Point'
    coordinates: [number, number] // [longitude, latitude]
    address?: string
    city?: string
    country?: string
    postalCode?: string
  }
  customerType?: 'individual' | 'business'
  businessName?: string
  companyAddress?: {
    address?: string
    city?: string
    country?: string
    postalCode?: string
  }
  profileImage?: string
  profileCompletedAt?: string
  professionalOnboardingCompletedAt?: string
  onboardingAgreements?: {
    rulesAccepted?: boolean
    termsAccepted?: boolean
    selfBillingAccepted?: boolean
    acceptedAt?: string
  }
  stripe?: {
    accountId?: string
    onboardingCompleted?: boolean
    payoutsEnabled?: boolean
    detailsSubmitted?: boolean
    chargesEnabled?: boolean
    accountStatus?: 'pending' | 'active' | 'restricted' | 'rejected'
    lastOnboardingRefresh?: string
    createdAt?: string
  }
  points?: number
  pointsExpiry?: string
  loyaltyLevel?: string
  totalSpent?: number
  totalBookings?: number
  professionalLevel?: 'New' | 'Level 1' | 'Level 2' | 'Level 3' | 'Expert'
  // Referral fields
  referralCode?: string
  referredBy?: string
  totalReferrals?: number
  completedReferrals?: number
  createdAt: string
  updatedAt: string
}

interface AuthContextType {
  user: User | null
  loading: boolean
  login: (email: string, password: string, options?: { skipRedirect?: boolean }) => Promise<boolean>
  signup: (userData: SignupData) => Promise<boolean>
  logout: () => Promise<void>
  checkAuth: (options?: { strict?: boolean }) => Promise<User | null>
  /**
   * Merge fields a successful write just returned (e.g. the new profile
   * picture) into the session user, so the header and profile settings update
   * at once instead of waiting for, or depending on, the next /auth/me.
   */
  updateUser: (patch: Partial<User>) => void
  isAuthenticated: boolean
}

interface SignupData {
  name: string
  email: string
  phone: string
  password: string
  role?: 'customer' | 'professional'
  customerType?: 'individual' | 'business'
  address?: string
  city?: string
  country?: string
  postalCode?: string
  latitude?: number
  longitude?: number
  companyName?: string
  vatNumber?: string
  isVatValidated?: boolean
  referralCode?: string
  marketingOptIn: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

const isProfessionalVerified = (user: User | null): boolean =>
  Boolean(user?.isEmailVerified && user?.isPhoneVerified)

const isProfessionalOnboardingComplete = (user: User | null): boolean =>
  Boolean(
    user?.professionalOnboardingCompletedAt ||
    (user?.role === 'professional' && user.professionalStatus && user.professionalStatus !== 'draft')
  )

const needsProfessionalOnboarding = (user: User | null): boolean =>
  Boolean(
    user?.role === 'professional' &&
    isProfessionalVerified(user) &&
    !isProfessionalOnboardingComplete(user)
  )

const mustCompleteProfessionalAccessFlow = (user: User | null): boolean =>
  Boolean(
    user?.role === 'professional' &&
    (!isProfessionalVerified(user) || !isProfessionalOnboardingComplete(user))
  )

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [isInitialized, setIsInitialized] = useState(false)
  const userRef = useRef<User | null>(null)
  const checkAuthGenerationRef = useRef(0)
  const authSessionEpochRef = useRef(0)
  const idExpiryAlertRef = useRef<string | null>(null)
  const idExpiryToastRef = useRef<string | number | null>(null)
  const router = useRouter()
  const pathname = useVisiblePathname()
  const tAuth = useTranslations('auth')
  const tErrors = useTranslations('common.errors')
  const errorMessage = useErrorMessage()

  const fetchCurrentUser = useCallback(async (): Promise<
    | { status: 'ok'; user: User }
    | { status: 'unauthorized' }
    | { status: 'transient' }
  > => {
    try {
      const token = getAuthToken()
      const headers: Record<string, string> = {}

      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }

      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/auth/me`, {
        credentials: 'include',
        headers
      })

      if (response.ok) {
        const data = await response.json()
        return { status: 'ok', user: data.user }
      }

      if (response.status === 401 || response.status === 403) {
        return { status: 'unauthorized' }
      }

      return { status: 'transient' }
    } catch (error) {
      console.error('Auth check failed:', error)
      return { status: 'transient' }
    }
  }, [])

  const checkAuth = useCallback(async (options?: { strict?: boolean }): Promise<User | null> => {
    const generation = ++checkAuthGenerationRef.current
    const sessionEpoch = authSessionEpochRef.current
    try {
      let result = await fetchCurrentUser()

      if (result.status === 'transient') {
        await new Promise(resolve => setTimeout(resolve, 600))
        // Bail if a newer checkAuth started while we waited.
        if (
          generation !== checkAuthGenerationRef.current ||
          sessionEpoch !== authSessionEpochRef.current
        ) {
          return options?.strict ? null : userRef.current
        }
        result = await fetchCurrentUser()
      }

      // Superseded checks must not clear or overwrite a newer session.
      if (
        generation !== checkAuthGenerationRef.current ||
        sessionEpoch !== authSessionEpochRef.current
      ) {
        return options?.strict ? null : userRef.current
      }

      if (result.status === 'ok') {
        setUser(result.user)
        return result.user
      }

      if (result.status === 'unauthorized') {
        setUser(null)
        setAuthToken(null)
        return null
      }

      return options?.strict ? null : userRef.current
    } finally {
      if (generation === checkAuthGenerationRef.current) {
        setLoading(false)
      }
    }
  }, [fetchCurrentUser])

  const updateUser = useCallback((patch: Partial<User>) => {
    if (!userRef.current) return
    // A /auth/me already in flight was read before this write: let it not
    // overwrite the fresher value with the stale one.
    checkAuthGenerationRef.current += 1
    setLoading(false)
    setUser(prev => (prev ? { ...prev, ...patch } : prev))
  }, [])

  const login = useCallback(async (email: string, password: string, options?: { skipRedirect?: boolean }): Promise<boolean> => {
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      })

      const data = await response.json().catch(() => null)

      if (response.ok && data?.success) {
        authSessionEpochRef.current += 1
        checkAuthGenerationRef.current += 1
        setLoading(false)
        setUser(data.user)
        setAuthToken(data.token)
        toast.success(tAuth('toasts.loginSuccess'))

        if (!options?.skipRedirect) {
          if (mustCompleteProfessionalAccessFlow(data.user)) {
            router.push('/professional/onboarding')
          } else {
            // Handle redirect after successful login: an explicit safe
            // checkout/private-workflow target wins, then the role default
            // (customers -> homepage, everyone else -> dashboard).
            const intendedPath = sessionStorage.getItem('redirectAfterAuth')
            if (intendedPath) {
              sessionStorage.removeItem('redirectAfterAuth')
            }
            router.push(resolvePostAuthRedirect({
              role: data.user?.role,
              explicitRedirect: intendedPath && intendedPath !== pathname ? intendedPath : null,
            }))
          }
        }

        return true
      } else {
        // `messageEn` carries the English copy when the API localized `msg`.
        const serverMessage =
          typeof data?.messageEn === 'string' ? data.messageEn : typeof data?.msg === 'string' ? data.msg : ''
        toast.error(
          /invalid (?:email|password|credentials)|incorrect (?:email|password)/i.test(serverMessage)
            ? tAuth('login.invalidCredentials')
            : errorMessage(data, tAuth('login.failed')),
        )
        return false
      }
    } catch (error) {
      console.error('Login error:', error)
      toast.error(errorMessage(error, tAuth('login.failed')))
      return false
    }
  }, [errorMessage, pathname, router, tAuth])

  const signup = useCallback(async (userData: SignupData): Promise<boolean> => {
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(userData),
      })

      const data = await response.json().catch(() => null)

      if (response.ok && data?.success) {
        authSessionEpochRef.current += 1
        checkAuthGenerationRef.current += 1
        setLoading(false)
        setUser(data.user)
        setAuthToken(data.token)
        toast.success(tAuth('toasts.accountCreated'))
        
        if (data.welcomeEmailSent) {
          setTimeout(() => {
            toast.success(`📧 ${tAuth('toasts.welcomeEmailSent')}`, {
              duration: 4000,
            })
          }, 1000)
        }
        
        return true
      } else {
        toast.error(errorMessage(data, tAuth('register.failed')))
        return false
      }
    } catch (error) {
      console.error('Signup error:', error)
      toast.error(errorMessage(error, tAuth('register.failed')))
      return false
    }
  }, [errorMessage, tAuth])

  const logout = useCallback(async () => {
    authSessionEpochRef.current += 1
    checkAuthGenerationRef.current += 1
    try {
      await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      })
    } catch (error) {
      console.error('Logout error:', error)
    } finally {
      setUser(null)
      setAuthToken(null)
      idExpiryAlertRef.current = null
      if (idExpiryToastRef.current !== null) {
        toast.dismiss(idExpiryToastRef.current)
        idExpiryToastRef.current = null
      }
      sessionStorage.removeItem('redirectAfterAuth')
      clearAllCheckoutDrafts(sessionStorage)
      // Unknown-outcome recovery records survive logout: the server list may
      // never contain a target whose request did not land, and they are the
      // only way back to its status check.
      pruneAnonymizeRecoveryStorageForLogout(sessionStorage)
      toast.success(tAuth('toasts.loggedOut'))
      router.push('/login')
    }
  }, [router, tAuth])

  // Middleware-like logic for route protection
  const handleRouteProtection = async (currentUser: User | null) => {
    if (isAuthRoute(pathname)) return
    const isUserAuthenticated = !!currentUser

    // Check if this is a role-restricted route
    const allowedRoles = getAllowedRoles(pathname)
    const isRoleRestrictedRoute = allowedRoles.length > 0

    // Force professional onboarding before accessing other pages
    if (isUserAuthenticated && mustCompleteProfessionalAccessFlow(currentUser) && !isProfessionalOnboardingRoute(pathname)) {
      router.replace('/professional/onboarding')
      return
    }

    // New projects need Stripe set up; editing an existing one (?id=) does not.
    const stripeRedirect = isUserAuthenticated
      ? projectWizardStripeRedirect(currentUser, pathname, typeof window !== 'undefined' ? window.location.search : '')
      : null
    if (stripeRedirect) {
      router.replace(stripeRedirect)
      return
    }

    // Handle protected routes (require authentication)
    if (isProtectedRoute(pathname) || isRoleRestrictedRoute) {
      if (!isUserAuthenticated) {
        // Store the intended path for redirect after login, including query
        // deep links (for example /support?tab=meeting).
        const intendedPath = `${pathname}${typeof window !== 'undefined' ? window.location.search : ''}`
        sessionStorage.setItem('redirectAfterAuth', intendedPath)
        router.replace(`/login?redirect=${encodeURIComponent(intendedPath)}`)
        return
      }

      // Check role-based access for role-restricted routes
      if (isRoleRestrictedRoute && !hasRoleAccess(currentUser.role, pathname)) {
        toast.error(pathname.startsWith('/admin') ? 'You do not have permission to access this page' : tErrors('forbidden'))
        router.replace('/dashboard?unauthorized=true')
        return
      }
    }
  }

  useEffect(() => {
    userRef.current = user
  }, [user])

  // Checkout drafts hold one customer's wizard answers: when the signed-in
  // account changes (another login, or the session ends), none may survive.
  const draftOwnerIdRef = useRef<string | null>(null)
  useEffect(() => {
    const currentId = user?._id ?? null
    if (draftOwnerIdRef.current && draftOwnerIdRef.current !== currentId) {
      clearAllCheckoutDrafts(sessionStorage)
    }
    draftOwnerIdRef.current = currentId
  }, [user?._id])

  useEffect(() => {
    let cancelled = false

    const initializeAuth = async () => {
      // Invite acceptance stores a fresh token then runs a strict checkAuth.
      // Skip the boot-time /me probe so a pre-token 401 cannot race and clear it.
      if (pathname.startsWith('/admin/accept-invite')) {
        authSessionEpochRef.current += 1
        checkAuthGenerationRef.current += 1
        setLoading(false)
        if (!cancelled) setIsInitialized(true)
        return
      }

      const currentUser = await checkAuth()

      if (cancelled) return

      const allowedRoles = getAllowedRoles(pathname)
      const isRoleRestrictedRoute = allowedRoles.length > 0
      const needsProtection =
        !isAuthRoute(pathname) &&
        (isRoleRestrictedRoute || isProtectedRoute(pathname) || !isPublicRoute(pathname))
      if (needsProtection) {
        await handleRouteProtection(currentUser)
      }

      if (!cancelled) {
        setIsInitialized(true)
      }
    }

    initializeAuth()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (isInitialized && !loading) {
      handleRouteProtection(user)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, user, isInitialized, loading])

  // Replay pending favorite once a customer logs in
  useEffect(() => {
    if (!user || user.role !== 'customer' || typeof window === 'undefined') return
    const raw = getMigratedItem('session', PENDING_FAVORITE_KEY, LEGACY_PENDING_FAVORITE_KEY)
    if (!raw) return
    removeMigratedItem('session', PENDING_FAVORITE_KEY, LEGACY_PENDING_FAVORITE_KEY)
    try {
      const parsed = JSON.parse(raw) as { targetType: string; targetId: string }
      if (!parsed?.targetType || !parsed?.targetId) return
      const token = getAuthToken()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`
      fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/favorites/toggle`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(parsed),
      })
        .then((r) => r.json())
        .then((json) => {
          if (json?.success && json.data?.favorited) {
            toast.success(tAuth('toasts.favoriteAdded'))
          }
        })
        .catch(() => {
          // silent — user can retry manually
        })
    } catch {
      // bad JSON; ignore
    }
  }, [user?._id, user?.role, tAuth])

  useEffect(() => {
    if (!user || user.role !== 'professional' || !user.idExpirationDate) {
      if (idExpiryToastRef.current !== null) {
        toast.dismiss(idExpiryToastRef.current)
        idExpiryToastRef.current = null
      }
      idExpiryAlertRef.current = null
      return
    }

    const exp = new Date(user.idExpirationDate)
    if (Number.isNaN(exp.getTime())) {
      if (idExpiryToastRef.current !== null) {
        toast.dismiss(idExpiryToastRef.current)
        idExpiryToastRef.current = null
      }
      idExpiryAlertRef.current = null
      return
    }

    const daysLeft = Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    if (daysLeft > 30) return

    const alertKey = `${user._id}-${user.idExpirationDate}`
    if (idExpiryAlertRef.current === alertKey) return
    idExpiryAlertRef.current = alertKey

    if (idExpiryToastRef.current !== null) {
      toast.dismiss(idExpiryToastRef.current)
    }

    const message = daysLeft > 0
      ? `Your ID expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Please update it.`
      : daysLeft === 0
        ? 'Your ID expires today. Please update it.'
        : 'Your ID has expired. Please update it to keep your profile active.'

    idExpiryToastRef.current = toast.warning(message, { duration: Infinity, closeButton: true })
  }, [user])

  const value = useMemo<AuthContextType>(() => ({
    user,
    loading,
    login,
    signup,
    logout,
    checkAuth,
    updateUser,
    isAuthenticated: !!user,
  }), [user, loading, login, signup, logout, checkAuth, updateUser])

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}
