'use client'

import { apiErrorFromBody } from '@/lib/apiErrors'

import { Suspense } from 'react'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useErrorMessage } from '@/lib/i18n/useErrorMessage'
import WizardLayout from '@/components/professional/project-wizard/WizardLayout'
import { Button } from '@/components/ui/button'
import Step1BasicInfo, { type Step1Ref } from '@/components/professional/project-wizard/Step1BasicInfo'
import Step2Subprojects, {
  PREDEFINED_ITEM_KEY_BY_ENGLISH_NAME,
  type Step2Ref,
} from '@/components/professional/project-wizard/Step2Subprojects'
import Step3ExtraOptions from '@/components/professional/project-wizard/Step3ExtraOptions'
import Step4FAQ from '@/components/professional/project-wizard/Step4FAQ'
import Step5RFQQuestions from '@/components/professional/project-wizard/Step5RFQQuestions'
import Step6PostBookingQuestions from '@/components/professional/project-wizard/Step6PostBookingQuestions'
import Step7CustomMessage from '@/components/professional/project-wizard/Step7CustomMessage'
import TutorialVideoCard from '@/components/tutorial/TutorialVideoCard'
import type { TutorialVideoId } from '@/lib/tutorialVideos'
import { toast } from 'sonner'
import { authFetch, getAuthToken } from '@/lib/utils'
import { uploadProjectMedia, type ProjectMediaKind } from '@/lib/projectMediaUpload'
import {
  appendProjectMedia,
  createProjectMediaUploader,
  normalizeProjectMedia,
  resolveWizardProjectId,
  type ProjectMediaLists,
  type ProjectMediaPending,
  type ProjectMediaUploader,
} from '@/lib/projectMediaUploads'
import { useAuth } from '@/contexts/AuthContext'
import { durationCount, packageDurationMode, withoutRetainedDurations } from '@/lib/packageDuration'
import {
  PROJECT_MANAGE_PATH,
  createLatestLoadGuard,
  fetchProjectForEditor,
  projectWizardStripeRedirect,
  resolveProjectEditorView,
  type ProjectLoadState,
} from '@/lib/projectEditorAccess'
import { useCurrency } from '@/contexts/CurrencyContext'
import { formatPriceModelLabel } from '@/lib/projectHighlights'
import { renovationPlanningForm, type RenovationPlanningForm } from '@/lib/renovationPlanningMode'
import {
  collectBlockingWizardErrors,
  collectStep1ComponentErrors,
  collectStepErrors,
  getStep1DataSignature,
  wizardStepCompletion,
  parseProjectSaveError,
  WIZARD_STEP_TITLES,
  type Step1ValidationContext,
  type WizardStepError,
} from '@/lib/projectWizardValidation'
import { useCatalogNames } from '@/lib/catalog/catalogNames'

/** Tutorial video shown at the top of a wizard step (create and edit). */
const STEP_TUTORIAL_VIDEOS: Partial<Record<number, TutorialVideoId>> = {
  1: 'projectStep1',
  2: 'projectStep2',
  3: 'projectStep3',
}

const PRICE_MODEL_KEYS = {
  fixed: 'priceModels.fixed',
  unit: 'priceModels.unit',
  rfq: 'priceModels.rfq',
  hour: 'priceModels.hour',
  day: 'priceModels.day',
  meter: 'priceModels.meter',
  m2: 'priceModels.m2',
  room: 'priceModels.room',
} as const

interface IIncludedItem {
  name: string
  description?: string
  isCustom: boolean
}

interface ISubproject {
  id: string
  name: string
  description: string
  projectType?: string[]
  customProjectType?: string
  professionalInputs?: Array<{
    fieldName: string
    value: string | number | { min: number; max: number } | undefined
  }>
  pricing: {
    type: 'fixed' | 'unit' | 'rfq'
    amount?: number
    priceRange?: { min?: number; max?: number }
    minProjectValue?: number
    minOrderQuantity?: number
    unit?: string
    durationBasis?: 'per_booking' | 'per_unit'
  }
  errors?: {
    priceRange?: string
  }
  included: IIncludedItem[]
  materialsIncluded?: boolean
  materials?: Array<{
    name: string
    quantity?: string
    unit?: string
    description?: string
  }>
  preparationDuration?: {
    value?: number
    unit: 'hours' | 'days'
  }
  executionDuration: {
    value?: number
    unit: 'hours' | 'days'
    range?: { min?: number; max?: number }
  }
  buffer?: {
    value?: number
    unit: 'hours' | 'days'
  }
  intakeDuration?: {
    value: number
    unit: 'hours' | 'days'
    buffer?: number
  }
  warrantyPeriod: { value: number; unit: 'months' | 'years' }
}

interface IExtraOption {
  id: string
  name: string
  description?: string
  price: number
  isCustom: boolean
}

interface ITermCondition {
  id: string
  name: string
  description: string
  type?: 'condition' | 'warning'
  additionalCost?: number
  isCustom: boolean
}

interface IFAQ {
  id: string
  question: string
  answer: string
  isGenerated: boolean
  isEditing?: boolean
}

interface IRFQQuestion {
  id: string
  question: string
  type: 'text' | 'multiple_choice' | 'attachment'
  options?: string[]
  isRequired: boolean
  professionalAttachments?: string[]
}

interface IPostBookingQuestion {
  id: string
  question: string
  type: 'text' | 'multiple_choice' | 'attachment'
  options?: string[]
  isRequired: boolean
  professionalAttachments?: string[]
}

interface ProjectData {
  _id?: string
  id?: string
  status?: 'draft' | 'pending_approval' | 'published' | 'rejected' | 'booked' | 'on_hold' | 'completed' | 'cancelled'
  timeMode?: 'hours' | 'days' | 'mixed'
  category?: string
  service?: string
  areaOfWork?: string
  distance?: {
    address: string
    useCompanyAddress: boolean
    maxKmRange?: number
    noBorders: boolean
    location?: {
      type: 'Point'
      coordinates: [number, number]
    }
  }
  resources?: string[]
  intakeMeeting?: {
    enabled: boolean
    resources: string[]
  }
  renovationPlanning?: RenovationPlanningForm
  projectType?: string[]
  description?: string
  priceModel?: string
  selectedPricingOption?: { name: string; pricingType: 'fixed_price' | 'price_per_unit'; unit?: string }
  keywords?: string[]
  title?: string
  media?: {
    images: string[]
    videos: string[]
  }
  serviceConfigurationId?: string
  vatProfessionalAnswers?: Array<{ fieldName: string; value: unknown }>
  certifications?: Array<{
    name: string
    fileUrl: string
    uploadedAt: Date
    isRequired: boolean
  }>
  subprojects?: ISubproject[]
  requiredProfessionalFields?: Array<{ fieldName: string; label?: string }>
  extraOptions?: IExtraOption[]
  termsConditions?: ITermCondition[]
  repeatBuyerDiscount?: {
    enabled: boolean
    percentage: number
    minPreviousBookings: number
    maxDiscountAmount?: number | null
  }
  faq?: IFAQ[]
  rfqQuestions?: IRFQQuestion[]
  postBookingQuestions?: IPostBookingQuestion[]
  customConfirmationMessage?: string
  customerPresence?: string
  currentStep?: number
  minResources?: number
  minOverlapPercentage?: number
  preparationDuration?: {
    value: number
    unit: 'hours' | 'days'
  }
  executionDuration?: {
    value: number
    unit: 'hours' | 'days'
  }
  bufferDuration?: {
    value: number
    unit: 'hours' | 'days'
  }
}

export default function ProjectCreatePage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-indigo-600" /></div>}>
      <ProjectCreateContent />
    </Suspense>
  )
}

function ProjectCreateContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const t = useTranslations('projects')
  const { serviceName, categoryName } = useCatalogNames()
  const getErrorText = useErrorMessage()
  const tWizard = useTranslations('projectWizard')
  const { formatMoney } = useCurrency()
  const { user, isAuthenticated, loading } = useAuth()
  const projectId = searchParams.get('id')
  const [currentStep, setCurrentStep] = useState(1)
  const step1Ref = useRef<Step1Ref>(null)
  const step2Ref = useRef<Step2Ref>(null)
  const [stepErrors, setStepErrors] = useState<string[]>([])
  const [projectData, setProjectData] = useState<ProjectData>({
    currentStep: 1,
    timeMode: 'days',
    distance: {
      address: '',
      useCompanyAddress: false,
      maxKmRange: undefined,
      noBorders: false
    },
    media: {
      images: [],
      videos: []
    },
    keywords: [],
    projectType: [],
    minResources: 1,
    minOverlapPercentage: 90,
    subprojects: [],
    extraOptions: [],
    termsConditions: [],
    repeatBuyerDiscount: { enabled: false, percentage: 5, minPreviousBookings: 1 },
    faq: [],
    rfqQuestions: [],
    postBookingQuestions: [],
    // New projects start Fixtract-managed and always save an explicit mode.
    renovationPlanning: renovationPlanningForm(null),
  })
  const [isLoading, setIsLoading] = useState(false)
  // Step 1 holds its own form copy hydrated on mount; bump this only when a
  // server load replaces projectData, so assigning the id on the first draft
  // save does not remount Step 1.
  const [step1HydrationKey, setStep1HydrationKey] = useState(0)
  // Id assigned by our own first draft save; the URL switch to ?id=… must not
  // reload (and overwrite) the in-memory wizard state.
  const selfAssignedProjectIdRef = useRef<string | null>(null)

  // Media uploads are owned here, not by Step 1, so they survive Step 1
  // unmounting/remounting and commit onto the latest projectData.
  const projectDataRef = useRef(projectData)
  projectDataRef.current = projectData
  const tWizardRef = useRef(tWizard)
  tWizardRef.current = tWizard
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const [mediaPending, setMediaPending] = useState<ProjectMediaPending>({ image: 0, video: 0 })
  const mediaUploaderRef = useRef<ProjectMediaUploader | null>(null)
  if (!mediaUploaderRef.current) {
    mediaUploaderRef.current = createProjectMediaUploader({
      getMedia: () => projectDataRef.current.media,
      getProjectId: () => resolveWizardProjectId(projectDataRef.current),
      isActive: () => mountedRef.current,
      onPendingChange: setMediaPending,
      upload: async (kind: ProjectMediaKind, file: File, uploadProjectId: string | undefined) => {
        const result = await uploadProjectMedia({
          apiBase: process.env.NEXT_PUBLIC_BACKEND_URL || '',
          kind,
          file,
          projectId: uploadProjectId,
          fetchImpl: authFetch,
        })
        if (result.ok) return result.url
        const tw = tWizardRef.current
        toast.error(
          result.status === 413
            ? tw('step1.toast.mediaUploadTooLarge', { file: file.name })
            : result.message || tw('step1.toast.mediaUploadFailed', { file: file.name })
        )
        return null
      },
      commit: (kind: ProjectMediaKind, urls: string[]) => {
        // Keep the ref current for slot counting before the next render.
        projectDataRef.current = { ...projectDataRef.current, media: appendProjectMedia(projectDataRef.current.media, kind, urls) }
        setProjectData(prev => ({ ...prev, media: appendProjectMedia(prev.media, kind, urls) }))
      },
    })
  }
  const hasPendingMediaUploads = mediaPending.image + mediaPending.video > 0
  const handleMediaChange = useCallback((update: (media: ProjectMediaLists) => ProjectMediaLists) => {
    setProjectData(prev => ({ ...prev, media: update(normalizeProjectMedia(prev.media)) }))
  }, [])
  const enqueueMediaUpload = useCallback(
    (kind: ProjectMediaKind, files: readonly File[]) => mediaUploaderRef.current!.enqueue(kind, files),
    []
  )
  /** True (and tells the user) while uploads would be lost or missing from a save. */
  const blockWhileUploading = () => {
    if (!mediaUploaderRef.current?.hasPending()) return false
    toast.error(tWizard('step1.toast.waitForUploads'))
    return true
  }
  useEffect(() => {
    if (!hasPendingMediaUploads) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasPendingMediaUploads])

  const [stepValidation, setStepValidation] = useState<boolean[]>(new Array(8).fill(false))
  const [visitedSteps, setVisitedSteps] = useState<boolean[]>([true, false, false, false, false, false, false, false])
  // FT1 #10: steps shown as done, derived from the saved data of reached steps.
  const completedSteps = useMemo(
    () => wizardStepCompletion(stepValidation, visitedSteps, projectData, tWizard),
    [stepValidation, visitedSteps, projectData, tWizard],
  )
  const [step1ValidationContext, setStep1ValidationContext] = useState<Step1ValidationContext | null>(null)
  const canCreateProjects = user?.professionalStatus === 'approved'

  useEffect(() => {
    if (loading) return

    if (!isAuthenticated) {
      router.replace(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      return
    }

    if (user?.role !== 'professional') {
      toast.error(t('create.onlyProfessionals'))
      router.replace('/dashboard')
      return
    }

    if (!canCreateProjects) {
      toast.error(t('create.adminApprovalRequired'))
      router.replace('/professional/projects/manage')
      return
    }

    // Same rule as the AuthContext route guard, re-checked here because a
    // query-only navigation (?id=… → no id) keeps the pathname, so the
    // guard does not run again. New projects need Stripe; editing does not.
    const stripeRedirect = projectWizardStripeRedirect(user, '/projects/create', projectId ? `?id=${encodeURIComponent(projectId)}` : '')
    if (stripeRedirect) router.replace(stripeRedirect)
  }, [loading, isAuthenticated, user, canCreateProjects, projectId, router, t])

  const normalizePreparationDuration = (subprojects?: ISubproject[]) => {
    if (!Array.isArray(subprojects)) return subprojects
    return subprojects.map((subproject) => {
      const preparationValue = subproject.preparationDuration?.value
      if (preparationValue == null) return subproject
      const preparationUnit =
        subproject.preparationDuration?.unit ??
        subproject.executionDuration?.unit ??
        'days'
      return {
        ...subproject,
        preparationDuration: {
          value: preparationValue,
          unit: preparationUnit
        }
      }
    })
  }

  // Load existing project data if editing. The wizard form stays hidden until
  // this settles (see resolveProjectEditorView), so a blank Step 1 can never
  // echo empty fields over the loaded project or save a duplicate.
  const [projectLoad, setProjectLoad] = useState<ProjectLoadState>({ status: 'idle' })
  const [projectLoadAttempt, setProjectLoadAttempt] = useState(0)
  const projectLoadGuardRef = useRef(createLatestLoadGuard())
  useEffect(() => {
    if (projectId && canCreateProjects && projectId !== selfAssignedProjectIdRef.current) {
      const guard = projectLoadGuardRef.current
      const isCurrent = guard.begin()
      const loadProject = async () => {
        setProjectLoad({ status: 'loading', projectId })
        const result = await fetchProjectForEditor({
          apiBase: process.env.NEXT_PUBLIC_BACKEND_URL || '',
          projectId,
          token: getAuthToken(),
        })
        // Superseded (StrictMode remount, id change, retry) or unmounted.
        if (!isCurrent() || !mountedRef.current) return

        if (!result.ok) {
          console.error('Failed to load project:', { status: result.status, kind: result.kind })
          if (result.kind === 'unauthorized') {
            setProjectLoad({ status: 'error', projectId, kind: result.kind, message: t('create.pleaseLogIn') })
            toast.error(t('create.pleaseLogIn'))
            router.replace(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)
            return
          }
          if (result.kind === 'not_found' || result.kind === 'forbidden') {
            const message = result.kind === 'not_found' ? t('page.notFound') : t('create.noPermission')
            setProjectLoad({ status: 'error', projectId, kind: result.kind, message })
            toast.error(message)
            router.replace(PROJECT_MANAGE_PATH)
            return
          }
          const error = result.error ?? apiErrorFromBody(result.body, t('create.loadFailed'), { status: result.status })
          const message = getErrorText(error, t('create.loadFailed'))
          setProjectLoad({ status: 'error', projectId, kind: result.kind, message })
          toast.error(message)
          return
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- server project shape, mapped field by field below
        const project = result.project as any
        setProjectData({
          id: project._id,
          status: project.status,
          currentStep: project.currentStep || 1,
          timeMode: project.timeMode || 'days',
          category: project.category,
          service: project.service,
          areaOfWork: project.areaOfWork,
          intakeMeeting: project.intakeMeeting || { enabled: false, resources: [] },
          renovationPlanning: renovationPlanningForm(project.renovationPlanning),
          distance: project.distance || {
            address: '',
            useCompanyAddress: false,
            maxKmRange: undefined,
            noBorders: false
          },
          media: { images: project.media?.images || [], videos: project.media?.videos || (project.media?.video ? [project.media.video] : []) },
          keywords: project.keywords || [],
          projectType: project.projectType || [],
          subprojects: project.subprojects || [],
          extraOptions: project.extraOptions || [],
          termsConditions: project.termsConditions || [],
          repeatBuyerDiscount: project.repeatBuyerDiscount || { enabled: false, percentage: 5, minPreviousBookings: 1 },
          faq: project.faq || [],
          rfqQuestions: project.rfqQuestions || [],
          postBookingQuestions: project.postBookingQuestions || [],
          resources: project.resources,
          minResources: project.minResources,
          minOverlapPercentage: project.minOverlapPercentage,
          preparationDuration: project.preparationDuration,
          executionDuration: project.executionDuration,
          bufferDuration: project.bufferDuration,
          description: project.description,
          priceModel: project.priceModel,
          title: project.title,
          customConfirmationMessage: project.customConfirmationMessage,
          customerPresence: project.customerPresence,
          serviceConfigurationId: project.serviceConfigurationId,
          vatProfessionalAnswers: project.vatProfessionalAnswers || [],
        })
        setStep1HydrationKey(key => key + 1)
        setCurrentStep(project.currentStep || 1)
        // FT1 #10: a reopened draft has been through every step up to the
        // one it reopens on, so those steps can show as done.
        setVisitedSteps(prev => prev.map((visited, index) => visited || index <= (project.currentStep || 1) - 1))
        setProjectLoad({ status: 'loaded', projectId })
      }

      void loadProject()
      return () => guard.invalidate()
    }
    // Next.js router is stable and we only want to run this effect when projectId changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, canCreateProjects, projectLoadAttempt])
  const editorView = resolveProjectEditorView({
    authLoading: loading,
    user,
    projectId,
    load: projectLoad,
  })

  // Manual save function for draft
  const saveProjectDraft = async (options?: { silent?: boolean }) => {
    // A save while uploads are in flight would persist the draft without them.
    if (blockWhileUploading()) return null
    try {
      // Ensure priceModel is always provided for backend requirements
      const computedPriceModel = (() => {
        const pm = (projectData.priceModel || '').trim()
        if (pm) return pm
        const isRenovation = (projectData.category || '').toLowerCase() === 'renovation'
        if (isRenovation) return 'rfq'
        // Derive from subprojects if available
        const subs = projectData.subprojects || []
        if (subs.length > 0) {
          if (subs.some(s => s.pricing?.type === 'rfq')) return 'rfq'
          return 'fixed'
        }
        return 'fixed'
      })()

      const projectFields = { ...projectData }
      delete projectFields.requiredProfessionalFields
      const dataToSave = {
        ...projectFields,
        media: {
          ...projectData.media,
          images: projectData.media?.images || [],
          videos: projectData.media?.videos || [],
          video: projectData.media?.videos?.[0],
        },
        subprojects: normalizePreparationDuration(withoutRetainedDurations(projectData.subprojects)),
        priceModel: computedPriceModel,
        currentStep
      }

      console.log('Saving project data:', dataToSave)

      const token = getAuthToken()
      // Always use POST /draft - the handler checks projectData.id to create or update
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/projects/draft`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(dataToSave),
        credentials: 'include'
      })

      if (response.ok) {
        const savedProject = await response.json()
        const savedProjectId = savedProject._id

        // Update project data with the saved project info, including status and ID if new
        setProjectData(prev => ({
          ...prev,
          id: savedProjectId, // Ensure ID is set for new projects
          status: savedProject.status // Update status in case it changed
        }))

        // If this was a new project (no existing projectData.id) and we got a new ID, update the URL
        if (!projectData.id && savedProjectId) {
          selfAssignedProjectIdRef.current = savedProjectId
          setProjectLoad({ status: 'loaded', projectId: savedProjectId })
          router.replace(`/projects/create?id=${savedProjectId}`, { scroll: false })
        }

        if (!options?.silent) {
          toast.success(t('create.draftSaved'))
        }
        setStepErrors([])
        return savedProject
      } else {
        const errorData = await response.json().catch(() => ({}))
        console.error('Save failed:', errorData)
        const parsed = parseProjectSaveError(errorData, tWizard)
        setStepErrors(parsed.messages)
        if (parsed.step != null && parsed.step !== currentStep) {
          const nextStep = parsed.step
          setCurrentStep(nextStep)
          setProjectData(prev => ({ ...prev, currentStep: nextStep }))
        }
        throw new Error(parsed.messages.join(' | '))
      }
    } catch (error) {
      console.error('Save error:', error)
      toast.error(getErrorText(error, t('create.saveFailed')))
      return null
    }
  }

  const handleStepChange = (step: number) => {
    if (step !== currentStep && blockWhileUploading()) return
    setStepErrors([])
    setCurrentStep(step)
    setVisitedSteps(prev => prev.map((visited, index) => visited || index === step - 1))
    setProjectData(prev => ({ ...prev, currentStep: step }))
  }

  const handleNext = (dataToValidate = projectData) => {
    if (blockWhileUploading()) return
    const errors = collectStepErrors(currentStep, dataToValidate, tWizard)
    if (errors.length > 0) {
      setStepErrors(errors)
      if (currentStep === 1) {
        step1Ref.current?.showValidationErrors()
      } else {
        toast.error(errors.join('. '))
      }
      return
    }

    setStepErrors([])
    if (currentStep < 8) {
      setCurrentStep(currentStep + 1)
      setVisitedSteps(prev => prev.map((visited, index) => visited || index === currentStep))
    }
  }

  const handlePrevious = () => {
    if (blockWhileUploading()) return
    if (currentStep > 1) {
      setStepErrors([])
      setCurrentStep(currentStep - 1)
      setVisitedSteps(prev => prev.map((visited, index) => visited || index === currentStep - 2))
    }
  }

  const handleDataChange = (stepData: Partial<ProjectData>) => {
    setProjectData(prev => ({ ...prev, ...stepData }))
  }

  const handleStepValidation = useCallback((step: number, isValid: boolean, validationContext?: Step1ValidationContext) => {
    if (step === 1) setStep1ValidationContext(validationContext || null)
    setStepValidation(prev => {
      const newValidation = [...prev]
      newValidation[step - 1] = isValid
      return newValidation
    })

  }, [])

  const getStep1SubmitErrors = useCallback(() => {
    if (!step1ValidationContext || step1ValidationContext.dataSignature !== getStep1DataSignature(projectData)) {
      return [
        step1ValidationContext
          ? t('create.step1Changed')
          : t('create.step1NotValidated'),
      ]
    }
    if (!step1ValidationContext.serviceConfigLoaded) {
      return [t('create.serviceConfigUnavailable')]
    }
    return collectStep1ComponentErrors(projectData, step1ValidationContext.serviceConfig, step1ValidationContext.addressValid, tWizard)
  }, [projectData, step1ValidationContext, t, tWizard])

  // One shared blocking-list builder so every entry point reports the same
  // steps in the same order (step 1 first, then steps 2-6).
  const buildBlockingWizardStepErrors = useCallback((): WizardStepError[] => {
    const blocking = collectBlockingWizardErrors(projectData, tWizard).filter((entry) => entry.step !== 1)
    const step1Errors = getStep1SubmitErrors()
    if (step1Errors.length > 0) blocking.unshift({ step: 1, stepTitle: WIZARD_STEP_TITLES[1], messages: step1Errors })
    return blocking
  }, [projectData, getStep1SubmitErrors, tWizard])

  // Step 8 is review-only. Required earlier steps must still be valid before submit.
  useEffect(() => {
    if (currentStep === 8) {
      const blocking = buildBlockingWizardStepErrors()
      handleStepValidation(8, blocking.length === 0)
      setStepErrors(blocking.flatMap((entry) => entry.messages))
    }
  }, [currentStep, buildBlockingWizardStepErrors, handleStepValidation])

  const goToFirstBlockingStep = (blocking: WizardStepError[]) => {
    const first = blocking[0]
    setCurrentStep(first.step)
    setProjectData(prev => ({ ...prev, currentStep: first.step }))
    setStepErrors(first.messages)
    if (first.step === 1) {
      step1Ref.current?.showValidationErrors()
    }
    toast.error(
      t('create.fixSteps', {
        count: blocking.length,
        step: first.step,
        stepTitle: tWizard(first.stepTitle),
      })
    )
  }

  const handleSubmit = async () => {
    if (isLoading) return // Prevent multiple submissions
    if (blockWhileUploading()) return

    const blocking = buildBlockingWizardStepErrors()
    if (blocking.length > 0) {
      goToFirstBlockingStep(blocking)
      return
    }

    setIsLoading(true)
    let shouldResetLoading = true
    try {
      console.log('Submit called - Current project status:', projectData.status)
      console.log('Full project data:', projectData)

      // Save current changes first before submitting
      let projectId = projectData.id
      if (!projectId) {
        const savedProject = await saveProjectDraft({ silent: true })
        if (!savedProject) {
          return
        }
        projectId = savedProject._id
      } else {
        // For existing projects (including duplicates), save changes first
        const savedProject = await saveProjectDraft({ silent: true })
        if (!savedProject) {
          return
        }
      }

      // Refresh project status from server before attempting submission
      try {
        const statusResponse = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/projects/${projectId}`, {
          credentials: 'include'
        })

        if (statusResponse.ok) {
          const currentProject = await statusResponse.json()
          console.log('Current project status from server:', currentProject.status)

          // Update local state with current status
          setProjectData(prev => ({ ...prev, status: currentProject.status }))

          // Check if project is already in pending_approval status
          if (currentProject.status === 'pending_approval') {
            console.log('Project already pending approval, redirecting...')
            toast.success(t('create.alreadySubmitted'))
            shouldResetLoading = false
            router.replace('/professional/projects/manage')
            return
          }

          // Handle on_hold projects - need to change to published first
          if (currentProject.status === 'on_hold') {
            console.log('On-hold project detected - changing to published status first')
            try {
              const statusChangeResponse = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/projects/${projectId}/status`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json'
                },
                credentials: 'include',
                body: JSON.stringify({ status: 'published' })
              })

              if (!statusChangeResponse.ok) {
                const statusError = await statusChangeResponse.json()
                console.error('Failed to change on_hold to published:', statusError)
                toast.error(t('create.prepareFailed'))
                return
              }

              console.log('Successfully changed on_hold project to published')
              setProjectData(prev => ({ ...prev, status: 'published' }))
            } catch (error) {
              console.error('Error changing status to published:', error)
              toast.error(t('create.prepareFailed'))
              return
            }
          }

          // For published projects, submission will change status to pending_approval
          if (currentProject.status === 'published') {
            console.log('Submitting published project - will change to pending_approval')
          }
        }
      } catch (error) {
        console.error('Failed to check project status:', error)
        // Continue with submission attempt if status check fails
      }

      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/projects/${projectId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include'
      })

      if (response.ok) {
        const submittedProject = await response.json()
        console.log('Project submitted successfully:', submittedProject)

        toast.success(t('create.submitted'))
        shouldResetLoading = false
        router.replace('/professional/projects/manage')
      } else {
        const error = await response.json().catch(() => ({}))
        console.error('Submission failed:', error)
        const parsed = parseProjectSaveError(error, tWizard)
        setStepErrors(parsed.messages)
        if (parsed.step != null && parsed.step !== currentStep) {
          const nextStep = parsed.step
          setCurrentStep(nextStep)
          setProjectData(prev => ({ ...prev, currentStep: nextStep }))
        }
        toast.error(parsed.messages.join(' | ') || t('create.submitFailed'))
      }
    } catch (error) {
      console.error('Submit error:', error)
      toast.error(t('create.submitFailed'))
    } finally {
      if (shouldResetLoading) {
        setIsLoading(false)
      }
    }
  }

  const handleShowValidationErrors = () => {
    if (blockWhileUploading()) return
    if (currentStep === 8) {
      const blocking = buildBlockingWizardStepErrors()
      if (blocking.length > 0) {
        goToFirstBlockingStep(blocking)
        return
      }
    }

    let validationData = projectData
    if (currentStep === 2 && step2Ref.current) {
      const latestStepData = step2Ref.current.getCurrentData()
      validationData = { ...projectData, ...latestStepData }
      handleDataChange(latestStepData)
      step2Ref.current.validateNow()
      const configurationStatus = step2Ref.current.getConfigurationStatus()
      if (configurationStatus) {
        const message = configurationStatus === 'failed'
          ? tWizard('step2.toast.configFailed')
          : tWizard('step2.toast.configLoading')
        setStepErrors([message])
        toast.error(message)
        return
      }
    }
    const errors = collectStepErrors(currentStep, validationData, tWizard)
    setStepErrors(errors)
    if (currentStep === 1 && errors.length > 0) {
      step1Ref.current?.showValidationErrors()
      return
    }
    if (errors.length > 0) {
      toast.error(errors.join('. '))
      return
    }
    if (currentStep === 8) {
      void handleSubmit()
      return
    }
    handleNext(validationData)
  }

  const priceModelLabel = (value?: string | null) => {
    if (!value) return t('common.notSpecified')
    const key = PRICE_MODEL_KEYS[value.toLowerCase() as keyof typeof PRICE_MODEL_KEYS]
    return key ? t(key) : formatPriceModelLabel(value)
  }

  const formatDurationValue = (value?: number, unit?: 'hours' | 'days') => {
    const count = durationCount(value)
    if (count === null) return t('common.notSet')
    return t(unit === 'days' ? 'units.days' : 'units.hours', { count })
  }

  const formatDurationRange = (
    min: number | undefined,
    max: number | undefined,
    unit: 'hours' | 'days'
  ) => {
    const unitWord = t(unit === 'days' ? 'unitWords.days' : 'unitWords.hours')
    if (min != null && max != null) {
      return t('create.durationRange', { min, max, unit: unitWord })
    }
    if (min != null) {
      return t('create.durationFrom', { min, unit: unitWord })
    }
    if (max != null) {
      return t('create.durationTo', { max, unit: unitWord })
    }
    return t('common.notSet')
  }

  const renderCurrentStep = () => {
    switch (currentStep) {
      case 1:
        return (
          <Step1BasicInfo
            key={step1HydrationKey}
            ref={step1Ref}
            data={projectData}
            media={projectData.media}
            mediaPending={mediaPending}
            onEnqueueMedia={enqueueMediaUpload}
            onMediaChange={handleMediaChange}
            onChange={handleDataChange}
            onValidate={(isValid, validationContext) => handleStepValidation(1, isValid, validationContext)}
          />
        )
      case 2:
        return (
          <Step2Subprojects
            ref={step2Ref}
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(2, isValid)}
          />
        )
      case 3:
        return (
          <Step3ExtraOptions
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(3, isValid)}
          />
        )
      case 4:
        return (
          <Step4FAQ
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(4, isValid)}
          />
        )
      case 5:
        return (
          <Step5RFQQuestions
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(5, isValid)}
          />
        )
      case 6:
        return (
          <Step6PostBookingQuestions
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(6, isValid)}
          />
        )
      case 7:
        return (
          <Step7CustomMessage
            data={projectData}
            onChange={handleDataChange}
            onValidate={(isValid) => handleStepValidation(7, isValid)}
          />
        )
      case 8:
        return (
          <div className="space-y-6">
            <div className="text-center">
              <h3 className="text-lg font-semibold mb-4">{t('create.reviewTitle')}</h3>
              <p className="text-gray-600 mb-6">{t('create.reviewDescription')}</p>
            </div>

            {/* Project Summary */}
            <div className="bg-white border rounded-lg p-6">
              <h4 className="font-semibold mb-4">{t('create.projectSummary')}</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div>
                  <strong>{t('create.categoryLabel')}</strong> {categoryName(projectData.category) || t('common.notSpecified')}
                </div>
                <div>
                  <strong>{t('create.serviceLabel')}</strong> {serviceName(projectData.service) || t('common.notSpecified')}
                </div>
                <div>
                  <strong>{t('create.priceModelLabel')}</strong> {priceModelLabel(projectData.priceModel)}
                </div>
                <div>
                  <strong>{t('create.serviceRangeLabel')}</strong> {projectData.distance?.noBorders
                    ? t('common.noBorders')
                    : projectData.distance?.maxKmRange != null
                      ? t('create.kmRange', { km: projectData.distance.maxKmRange })
                      : t('common.notSpecified')}
                </div>
              </div>

              {projectData.title && (
                <div className="mt-4">
                  <strong>{t('create.titleLabel')}</strong>
                  <p className="mt-1 text-gray-700">{projectData.title}</p>
                </div>
              )}

              {projectData.description && (
                <div className="mt-4">
                  <strong>{t('create.descriptionLabel')}</strong>
                  <p className="mt-1 text-gray-700 break-words whitespace-pre-wrap">{projectData.description.length > 200 ? `${projectData.description.substring(0, 200)}...` : projectData.description}</p>
                </div>
              )}
            </div>

            {/* Subprojects side-by-side comparison */}
            {projectData.subprojects && projectData.subprojects.length > 0 && (
              <div className="bg-white border rounded-lg p-6">
                <h4 className="font-semibold mb-4">{t('create.servicePackages', { count: projectData.subprojects.length })}</h4>
                <div className={`grid gap-4 ${projectData.subprojects.length === 1 ? 'grid-cols-1' : projectData.subprojects.length === 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'}`}>
                  {projectData.subprojects.map((sub, idx) => (
                    <div key={sub.id || idx} className="border rounded-lg p-4 bg-gray-50">
                      <div className="flex items-center justify-between mb-2">
                        <h5 className="font-semibold text-sm">{sub.name || t('create.packageFallback', { index: idx + 1 })}</h5>
                        <span className="text-xs bg-blue-100 text-blue-800 px-2 py-0.5 rounded">{priceModelLabel(sub.pricing.type)}</span>
                      </div>
                      {sub.description && <p className="text-xs text-gray-600 mb-3">{sub.description}</p>}

                      <div className="space-y-2 text-xs">
                        {/* Pricing */}
                        <div className="flex justify-between">
                          <span className="text-gray-500">{t('create.price')}</span>
                          <span className="font-medium">
                            {sub.pricing.type === 'fixed' && sub.pricing.amount != null ? formatMoney(sub.pricing.amount) : ''}
                            {sub.pricing.type === 'unit' && sub.pricing.amount != null ? `${formatMoney(sub.pricing.amount)}${t('create.perUnitSuffix')}` : ''}
                            {sub.pricing.type === 'rfq' ? t('create.quoteRequired') : ''}
                            {sub.pricing.type === 'rfq' && sub.pricing.priceRange?.min != null && sub.pricing.priceRange?.max != null && (
                              <span className="text-gray-500 ml-1">
                                {t('create.priceRange', {
                                  min: formatMoney(sub.pricing.priceRange.min),
                                  max: formatMoney(sub.pricing.priceRange.max),
                                })}
                              </span>
                            )}
                          </span>
                        </div>
                        {sub.pricing.type === 'unit' && sub.pricing.minOrderQuantity != null && (
                          <div className="flex justify-between">
                            <span className="text-gray-500">{t('create.minOrderQty')}</span>
                            <span className="font-medium">{sub.pricing.minOrderQuantity}</span>
                          </div>
                        )}

                        {/* Timing */}
                        {sub.preparationDuration?.value != null && (
                          <div className="flex justify-between">
                            <span className="text-gray-500">{t('create.preparation')}</span>
                            <span>{formatDurationValue(sub.preparationDuration.value, sub.preparationDuration.unit)}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-gray-500">{t('create.execution')}</span>
                          <span>
                            {sub.pricing.type === 'rfq'
                              ? (() => {
                                const r = sub.executionDuration?.range;
                                const unit = sub.executionDuration?.unit || 'days';
                                if (r?.min != null || r?.max != null) {
                                  return formatDurationRange(r?.min, r?.max, unit);
                                }
                                return formatDurationValue(sub.executionDuration?.value, unit);
                              })()
                              : packageDurationMode(sub.pricing) === 'customer_hours'
                                ? tWizard('step2.timing.determinedByCustomer')
                                : packageDurationMode(sub.pricing) === 'per_unit' && sub.executionDuration?.value != null
                                  ? tWizard('step2.summary.durationPerUnit', {
                                    value: sub.executionDuration.value,
                                    unit: t(sub.executionDuration.unit === 'days' ? 'unitWords.days' : 'unitWords.hours'),
                                    pricingUnit: sub.pricing.unit || '',
                                  })
                                  : formatDurationValue(sub.executionDuration?.value, sub.executionDuration?.unit)}
                          </span>
                        </div>
                        {sub.buffer?.value != null && sub.buffer.value > 0 && (
                          <div className="flex justify-between">
                            <span className="text-gray-500">{t('create.buffer')}</span>
                            <span>{formatDurationValue(sub.buffer.value, sub.buffer.unit)}</span>
                          </div>
                        )}

                        {/* Warranty */}
                        <div className="flex justify-between">
                          <span className="text-gray-500">{t('create.warranty')}</span>
                          <span>
                            {!sub.warrantyPeriod || sub.warrantyPeriod.value === 0
                              ? t('create.none')
                              : t(sub.warrantyPeriod.unit === 'months' ? 'units.months' : 'units.years', { count: sub.warrantyPeriod.value })}
                          </span>
                        </div>

                        {/* Materials */}
                        <div className="flex justify-between">
                          <span className="text-gray-500">{t('create.materials')}</span>
                          <span>{sub.materialsIncluded ? t('create.included') : t('create.notIncluded')}</span>
                        </div>
                        {sub.materialsIncluded && sub.materials && sub.materials.length > 0 && (
                          <div className="pl-2 border-l-2 border-gray-200">
                            {sub.materials.map((m, mi) => (
                              <div key={mi} className="text-gray-600">{m.name}{m.quantity ? ` (${m.quantity}${m.unit ? ` ${m.unit}` : ''})` : ''}</div>
                            ))}
                          </div>
                        )}

                        {/* Included items */}
                        {(sub.included ?? []).length > 0 && (
                          <div>
                            <span className="text-gray-500">{t('create.includedItems', { count: (sub.included ?? []).length })}</span>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {(sub.included ?? []).map((item, ii) => {
                                // Predefined quick-adds are stored by canonical English name;
                                // resolve the active-locale label, leave custom names as-is.
                                const predefinedKey = PREDEFINED_ITEM_KEY_BY_ENGLISH_NAME.get(item.name);
                                return (
                                  <span key={ii} className="bg-green-100 text-green-800 text-[10px] px-1.5 py-0.5 rounded">{predefinedKey ? tWizard(`step2.predefinedItems.${predefinedKey}`) : item.name}</span>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Professional inputs / service parameters */}
                        {sub.professionalInputs && sub.professionalInputs.length > 0 && (
                          <div>
                            <span className="text-gray-500">{t('create.serviceParameters')}</span>
                            <div className="mt-1 space-y-0.5">
                              {sub.professionalInputs.map((input, ii) => (
                                <div key={ii} className="flex justify-between">
                                  <span className="text-gray-600">{input.fieldName}:</span>
                                  <span className="font-medium">
                                    {typeof input.value === 'object' && input.value !== null && 'min' in input.value && 'max' in input.value
                                      ? `${input.value.min}-${input.value.max}`
                                      : String(input.value)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Extra Options */}
            {projectData.extraOptions && projectData.extraOptions.length > 0 && (
              <div className="bg-white border rounded-lg p-6">
                <h4 className="font-semibold mb-4">{t('create.extraOptions', { count: projectData.extraOptions.length })}</h4>
                <div className="space-y-2 text-sm">
                  {projectData.extraOptions.map((opt) => (
                    <div key={opt.id} className="flex justify-between p-2 bg-gray-50 rounded">
                      <span>{opt.name}</span>
                      <span className="font-medium">{formatMoney(opt.price ?? 0)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Terms & Conditions */}
            {projectData.termsConditions && projectData.termsConditions.length > 0 && (
              <div className="bg-white border rounded-lg p-6">
                <h4 className="font-semibold mb-4">{t('create.terms', { count: projectData.termsConditions.length })}</h4>
                <div className="space-y-2 text-sm">
                  {projectData.termsConditions.map((term) => (
                    <div key={term.id} className="p-2 bg-gray-50 rounded">
                      <div className="flex justify-between">
                        <span className="font-medium">
                          {term.name}
                          {term.type === 'warning' && <span className="ml-1 text-xs text-yellow-600">{t('create.warningParen')}</span>}
                        </span>
                        {term.type !== 'warning' && term.additionalCost != null && term.additionalCost > 0 && (
                          <span className="text-red-600">+{formatMoney(term.additionalCost ?? 0)}</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-600 mt-1">{term.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FAQ */}
            {projectData.faq && projectData.faq.length > 0 && (
              <div className="bg-white border rounded-lg p-6">
                <h4 className="font-semibold mb-4">{t('create.faq', { count: projectData.faq.length })}</h4>
                <div className="space-y-3 text-sm">
                  {projectData.faq.map((item) => (
                    <div key={item.id} className="p-3 bg-gray-50 rounded">
                      <div className="font-medium">{t('create.question', { question: item.question })}</div>
                      <div className="text-gray-600 mt-1">{t('create.answer', { answer: item.answer })}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Custom Confirmation Message */}
            {projectData.customConfirmationMessage && (
              <div className="bg-white border rounded-lg p-6">
                <h4 className="font-semibold mb-4">{t('create.customConfirmation')}</h4>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{projectData.customConfirmationMessage}</p>
              </div>
            )}
          </div>
        )
      default:
        return null
    }
  }

  if (editorView !== 'ready') {
    const loadError = editorView === 'load-error' && projectLoad.status === 'error' ? projectLoad : null
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        {loadError ? (
          <div role="alert" className="w-full max-w-md rounded-lg border border-red-200 bg-white p-6 text-center shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900">{t('create.loadErrorTitle')}</h2>
            <p className="mt-2 text-sm text-gray-600">{loadError.message || t('create.loadFailed')}</p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              {loadError.kind === 'failed' && (
                <Button onClick={() => setProjectLoadAttempt(attempt => attempt + 1)}>{t('create.retryLoad')}</Button>
              )}
              <Button variant="outline" onClick={() => router.push(PROJECT_MANAGE_PATH)}>{t('create.backToProjects')}</Button>
            </div>
          </div>
        ) : (
          <div role="status" className="flex flex-col items-center gap-3 text-sm text-gray-600">
            <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-indigo-600" />
            <span>{editorView === 'loading-project' ? t('create.loadingProject') : t('create.checkingAccess')}</span>
          </div>
        )}
      </div>
    )
  }

  return (
    <WizardLayout
      currentStep={currentStep}
      onStepChange={handleStepChange}
      onSaveDraft={saveProjectDraft}
      onNext={handleNext}
      onPrevious={handlePrevious}
      onSubmit={handleSubmit}
      onShowValidationErrors={handleShowValidationErrors}
      validationMessages={stepErrors}
      isLoading={isLoading}
      isEditing={!!projectId}
      projectStatus={projectData.status}
      stepValidation={completedSteps}
      visitedSteps={visitedSteps}
    >
      {STEP_TUTORIAL_VIDEOS[currentStep] && (
        <TutorialVideoCard
          key={STEP_TUTORIAL_VIDEOS[currentStep]}
          videoId={STEP_TUTORIAL_VIDEOS[currentStep]}
          className="mb-6"
        />
      )}
      {renderCurrentStep()}
    </WizardLayout>
  )
}
