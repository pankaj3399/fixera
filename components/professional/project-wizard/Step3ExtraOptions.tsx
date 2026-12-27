'use client'

import { useState, useEffect, useRef } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import {
  Plus,
  Trash2,
  Settings,
  DollarSign,
  AlertTriangle,
  FileText,
  User,
  Clock,
  Repeat
} from "lucide-react"
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { getAuthToken } from '@/lib/utils'
import { useCommissionRate } from '@/hooks/useCommissionRate'
import { useCurrency } from '@/contexts/CurrencyContext'
import { useFetchedContentText } from '@/hooks/useFetchedContentText'
import { useWizardTemplateText } from './wizardTemplates'

const parseNumericInput = (raw: string): number | undefined => {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const parsed = parseFloat(trimmed);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
};

interface IExtraOption {
  id: string
  name: string
  description?: string
  price: number
  isCustom: boolean
  isCustomizable?: boolean
  customDescription?: string
}

interface ITermCondition {
  id: string
  name: string
  description: string
  type?: 'condition' | 'warning'
  additionalCost?: number
  isCustom: boolean
}

interface IRepeatBuyerDiscount {
  enabled: boolean
  percentage: number
  minPreviousBookings: number
  maxDiscountAmount?: number | null
}

interface ProjectData {
  extraOptions?: IExtraOption[]
  termsConditions?: ITermCondition[]
  category?: string
  service?: string
  customerPresence?: string
  areaOfWork?: string
  repeatBuyerDiscount?: IRepeatBuyerDiscount
}

interface Step3Props {
  data: ProjectData
  onChange: (data: ProjectData) => void
  onValidate: (isValid: boolean) => void
}

// Predefined extra options by service category
const PREDEFINED_EXTRA_OPTIONS = {
  'plumber': [
    { name: 'Emergency call-out', price: 75 },
    { name: 'Weekend/holiday work', price: 50 },
    { name: 'Extended warranty (3 years)', price: 100 },
    { name: 'Premium materials upgrade', price: 150 },
    { name: 'Same-day service', price: 40 },
    { name: '24/7 support hotline', price: 30 }
  ],
  'electrician': [
    { name: 'Emergency electrical service', price: 85 },
    { name: 'Safety certificate', price: 60 },
    { name: 'Smart home integration', price: 200 },
    { name: 'Energy efficiency consultation', price: 120 },
    { name: 'Surge protection installation', price: 180 },
    { name: 'After-hours work', price: 45 }
  ],
  'painter': [
    { name: 'Premium paint finish', price: 80 },
    { name: 'Furniture protection service', price: 35 },
    { name: 'Color consultation', price: 50 },
    { name: 'Express completion', price: 100 },
    { name: 'Eco-friendly paint option', price: 60 },
    { name: 'Touch-up service (6 months)', price: 40 }
  ],
  'default': [
    { name: 'Rush delivery', price: 50 },
    { name: 'Weekend work', price: 40 },
    { name: 'Extended warranty', price: 75 },
    { name: 'Premium materials', price: 100 },
    { name: 'Additional consultation', price: 60 },
    { name: 'Express service', price: 80 }
  ]
}

// Predefined terms and conditions
const PREDEFINED_TERMS = {
  'plumber': [
    { name: 'Customer must be present', cost: 0, description: 'Customer or authorized representative must be present during work' },
    { name: 'Access to all work areas', cost: 25, description: 'If access is restricted, additional visit may be charged' },
    { name: 'Water supply available', cost: 0, description: 'Working water supply must be available for testing' },
    { name: 'Clear work area', cost: 30, description: 'Work area must be cleared of personal items' },
    { name: 'Parking availability', cost: 15, description: 'Free parking space within 50m of property' }
  ],
  'electrician': [
    { name: 'Power disconnection notice', cost: 0, description: 'Customer must arrange power disconnection with utility company' },
    { name: 'Safety clearance', cost: 0, description: 'All electrical panels must be accessible and clearly marked' },
    { name: 'Material storage space', cost: 20, description: 'Secure area required for storing electrical materials' },
    { name: 'Customer must be present', cost: 0, description: 'Customer presence required for safety briefing' },
    { name: 'Clean work environment', cost: 25, description: 'Dust-free environment required for sensitive electrical work' }
  ],
  'painter': [
    { name: 'Room preparation', cost: 40, description: 'Customer must remove all furniture and cover floors' },
    { name: 'Surface condition', cost: 60, description: 'Walls must be clean and free of major defects' },
    { name: 'Weather conditions', cost: 0, description: 'Exterior work depends on suitable weather conditions' },
    { name: 'Color approval', cost: 0, description: 'Customer must approve all colors before application' },
    { name: 'Ventilation requirements', cost: 15, description: 'Adequate ventilation must be available during work' }
  ],
  'default': [
    { name: 'Customer must be present', cost: 0, description: 'Customer or representative must be available during service' },
    { name: 'Work area access', cost: 20, description: 'Clear and safe access to all work areas required' },
    { name: 'Material storage', cost: 15, description: 'Secure space required for storing materials and tools' },
    { name: 'Parking availability', cost: 10, description: 'Parking space required within reasonable distance' },
    { name: 'Payment terms', cost: 0, description: 'Payment due upon completion unless otherwise agreed' }
  ]
}

const CUSTOMER_PRESENCE_OPTIONS = [
  { value: 'not_required', labelKey: 'step3.customerPresence.options.notRequired' },
  { value: 'available', labelKey: 'step3.customerPresence.options.available' },
  { value: 'first_hour_only', labelKey: 'step3.customerPresence.options.firstHourOnly' },
  { value: 'present_throughout', labelKey: 'step3.customerPresence.options.presentThroughout' }
] as const

export default function Step3ExtraOptions({ data, onChange, onValidate }: Step3Props) {
  const t = useTranslations('projectWizardSteps')
  const { formatMoney } = useCurrency()
  const { ct, addTranslations } = useFetchedContentText()
  const templateText = useWizardTemplateText()
  // Suggestions of the admin or the app in the page language; what the professional typed stays as written.
  const shown = (text: string, isCustom = false) => {
    if (isCustom) return text
    const configured = ct(text)
    return configured !== text ? configured : templateText(text)
  }
  const [extraOptions, setExtraOptions] = useState<IExtraOption[]>(
    data.extraOptions || []
  )
  const [termsConditions, setTermsConditions] = useState<ITermCondition[]>(
    data.termsConditions || []
  )
  const [customerPresence, setCustomerPresence] = useState<string>(
    data.customerPresence || ''
  )
  const [repeatBuyerDiscount, setRepeatBuyerDiscount] = useState<IRepeatBuyerDiscount>(
    data.repeatBuyerDiscount || { enabled: false, percentage: 5, minPreviousBookings: 1 }
  )
  // Professionals price their own base amounts locally with their rate (no customer endpoint).
  const { commissionPercent, commissionedPrice: customerPrice } = useCommissionRate()
  const [customExtraName, setCustomExtraName] = useState('')
  const [customExtraPrice, setCustomExtraPrice] = useState('')
  const [customTermName, setCustomTermName] = useState('')
  const [customTermDescription, setCustomTermDescription] = useState('')
  const [customTermCost, setCustomTermCost] = useState('')
  const [validationErrors, setValidationErrors] = useState<string[]>([])
  // Admin-configured defaults
  const [configExtraOptions, setConfigExtraOptions] = useState<Array<{ name: string; description?: string; isCustomizable?: boolean }>>([])
  const [configConditions, setConfigConditions] = useState<Array<{ text: string; type: 'condition' | 'warning' }>>([])

  // Fetch admin-configured items for the selected service
  useEffect(() => {
    const controller = new AbortController()

    const fetchServiceConfiguration = async () => {
      if (!data.category || !data.service) {
        setConfigExtraOptions([])
        setConfigConditions([])
        return
      }

      try {
        const params = new URLSearchParams({ category: data.category, service: data.service })
        if (data.areaOfWork) params.append('areaOfWork', data.areaOfWork)

        const res = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/user/service-configuration?${params}`, {
          credentials: 'include',
          signal: controller.signal
        })
        if (res.ok) {
          const json = await res.json()
          setConfigExtraOptions(json?.data?.extraOptions || [])
          setConfigConditions(json?.data?.conditionsAndWarnings || [])
          addTranslations(json?.contentTranslations)
        } else {
          setConfigExtraOptions([])
          setConfigConditions([])
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
        // silent fail to avoid noisy toasts on every render
        setConfigExtraOptions([])
        setConfigConditions([])
      }
    }

    fetchServiceConfiguration()

    return () => {
      controller.abort()
    }
  }, [data.category, data.service, data.areaOfWork, addTranslations])

  const latestDataRef = useRef(data)
  useEffect(() => {
    latestDataRef.current = data
  }, [data])

  useEffect(() => {
    onChange({ ...latestDataRef.current, extraOptions, termsConditions, customerPresence, repeatBuyerDiscount })

    const errors: string[] = []
    if (!customerPresence) {
      errors.push('customerPresenceRequired')
    }
    if (repeatBuyerDiscount.enabled) {
      if (repeatBuyerDiscount.percentage < 1 || repeatBuyerDiscount.percentage > 20) {
        errors.push('discountPercentageRange')
      }
      if (repeatBuyerDiscount.minPreviousBookings < 1) {
        errors.push('minBookingsAtLeastOne')
      }
      if (repeatBuyerDiscount.maxDiscountAmount != null && repeatBuyerDiscount.maxDiscountAmount < 0) {
        errors.push('maxCapNonNegative')
      }
    }
    setValidationErrors(errors)
    onValidate(errors.length === 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraOptions, termsConditions, customerPresence, repeatBuyerDiscount])

  const validateForm = () => {
    const errors: string[] = []

    // Customer presence is now required
    if (!customerPresence) {
      errors.push('customerPresenceRequired')
    }

    setValidationErrors(errors)
    const isValid = errors.length === 0
    onValidate(isValid)
  }

  const getPredefinedExtraOptions = () => {
    if (configExtraOptions.length > 0) {
      return configExtraOptions.map(o => ({ name: o.name, price: 0, isCustomizable: !!o.isCustomizable, description: o.description }))
    }
    const service = data.service || 'default'
    return (PREDEFINED_EXTRA_OPTIONS[service as keyof typeof PREDEFINED_EXTRA_OPTIONS] || PREDEFINED_EXTRA_OPTIONS.default)
      .map(o => ({ ...o, isCustomizable: false }))
  }

  const getPredefinedTerms = (): { name: string; description: string; cost: number; type?: 'condition' | 'warning' }[] => {
    if (configConditions.length > 0) {
      return configConditions.map(c => ({
        name: c.text,
        description: c.text,
        cost: 0,
        type: c.type as 'condition' | 'warning'
      }))
    }
    const service = data.service || 'default'
    const terms = PREDEFINED_TERMS[service as keyof typeof PREDEFINED_TERMS] || PREDEFINED_TERMS.default
    return terms.map(t => ({ ...t, type: 'condition' as const }))
  }

  const addPredefinedExtraOption = (option: { name: string; price: number; isCustomizable?: boolean; description?: string }) => {
    if (extraOptions.length >= 10) {
      toast.error(t('step3.extraOptions.maxReached'))
      return
    }

    if (extraOptions.some(opt => opt.name === option.name)) {
      toast.error(t('step3.extraOptions.alreadyAdded'))
      return
    }

    const newOption: IExtraOption = {
      id: Date.now().toString(),
      name: option.name,
      description: option.description,
      price: option.price,
      isCustom: false,
      isCustomizable: option.isCustomizable,
    }

    setExtraOptions([...extraOptions, newOption])
  }

  const addCustomExtraOption = () => {
    if (extraOptions.length >= 10) {
      toast.error(t('step3.extraOptions.maxReached'))
      return
    }

    if (!customExtraName.trim() || !customExtraPrice) {
      toast.error(t('step3.extraOptions.fillNameAndPrice'))
      return
    }

    if (extraOptions.some(opt => opt.name === customExtraName.trim())) {
      toast.error(t('step3.extraOptions.nameAlreadyUsed'))
      return
    }

    const newOption: IExtraOption = {
      id: Date.now().toString(),
      name: customExtraName.trim(),
      price: parseNumericInput(customExtraPrice) || 0,
      isCustom: true
    }

    setExtraOptions([...extraOptions, newOption])
    setCustomExtraName('')
    setCustomExtraPrice('')
  }

  const removeExtraOption = (id: string) => {
    setExtraOptions(extraOptions.filter(opt => opt.id !== id))
  }

  const updateExtraOption = (id: string, updates: Partial<IExtraOption>) => {
    setExtraOptions(extraOptions.map(opt =>
      opt.id === id ? { ...opt, ...updates } : opt
    ))
  }

  const addPredefinedTerm = (term: { name: string; cost: number; description: string; type?: 'condition' | 'warning' }) => {
    if (termsConditions.length >= 5) {
      toast.error(t('step3.terms.maxReached'))
      return
    }

    if (termsConditions.some(t => t.name === term.name)) {
      toast.error(t('step3.terms.alreadyAdded'))
      return
    }

    const newTerm: ITermCondition = {
      id: Date.now().toString(),
      name: term.name,
      description: term.description,
      type: term.type || 'condition',
      additionalCost: term.cost > 0 ? term.cost : undefined,
      isCustom: false
    }

    setTermsConditions([...termsConditions, newTerm])
  }

  const addCustomTerm = () => {
    if (termsConditions.length >= 5) {
      toast.error(t('step3.terms.maxReached'))
      return
    }

    if (!customTermName.trim() || !customTermDescription.trim()) {
      toast.error(t('step3.terms.fillNameAndDescription'))
      return
    }

    if (termsConditions.some(t => t.name === customTermName.trim())) {
      toast.error(t('step3.terms.nameAlreadyUsed'))
      return
    }

    const newTerm: ITermCondition = {
      id: Date.now().toString(),
      name: customTermName.trim(),
      description: customTermDescription.trim(),
      type: 'condition',
      additionalCost: parseNumericInput(customTermCost),
      isCustom: true
    }

    setTermsConditions([...termsConditions, newTerm])
    setCustomTermName('')
    setCustomTermDescription('')
    setCustomTermCost('')
  }

  const removeTerm = (id: string) => {
    setTermsConditions(termsConditions.filter(term => term.id !== id))
  }

  const updateTerm = (id: string, updates: Partial<ITermCondition>) => {
    setTermsConditions(termsConditions.map(term =>
      term.id === id ? { ...term, ...updates } : term
    ))
  }

  const extraOptionsTotal = extraOptions.reduce((sum, opt) => sum + opt.price, 0)

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Settings className="w-5 h-5" />
            <span>{t('step3.title')}</span>
          </CardTitle>
          <CardDescription>
            {t('step3.description')}
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Customer Presence Section - REQUIRED */}
      <Card className="border-2 border-blue-500">
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <User className="w-5 h-5" />
            <span>{t('step3.customerPresence.title')}</span>
          </CardTitle>
          <CardDescription>
            {t('step3.customerPresence.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <Label className="text-sm font-medium">
              {t('step3.customerPresence.label')}
            </Label>
            {validationErrors.includes('customerPresenceRequired') && (
              <div className="flex items-center space-x-2 text-red-600 text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>{t('step3.customerPresence.selectError')}</span>
              </div>
            )}
            <Select value={customerPresence || undefined} onValueChange={setCustomerPresence}>
              <SelectTrigger className={`w-full ${!customerPresence && validationErrors.length > 0 ? 'border-red-500' : ''}`}>
                <SelectValue placeholder={t('step3.customerPresence.placeholder')} />
              </SelectTrigger>
              <SelectContent>
                {CUSTOMER_PRESENCE_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {customerPresence && (
              <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span className="text-sm font-medium text-blue-900">
                    {t('step3.customerPresence.selected', {
                      label: t(
                        CUSTOMER_PRESENCE_OPTIONS.find(opt => opt.value === customerPresence)?.labelKey
                          ?? 'step3.customerPresence.options.notRequired'
                      )
                    })}
                  </span>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Extra Options Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <DollarSign className="w-5 h-5" />
              <span>{t('step3.extraOptions.title')}</span>
            </div>
            <Badge variant="outline">
              {extraOptions.length}/10
            </Badge>
          </CardTitle>
          <CardDescription>
            {t('step3.extraOptions.description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Predefined Options */}
          <div>
            <Label className="text-sm font-medium">{t('step3.extraOptions.quickAdd')}</Label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
              {getPredefinedExtraOptions().map((option, index) => (
                <Button
                  key={index}
                  variant="outline"
                  className="h-auto justify-between gap-3 whitespace-normal p-3"
                  onClick={() => addPredefinedExtraOption(option)}
                  disabled={extraOptions.some(opt => opt.name === option.name) || extraOptions.length >= 10}
                >
                  <span className="text-left">
                    <div className="font-medium flex items-center gap-1.5">
                      {shown(option.name)}
                      {option.isCustomizable && (
                        <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded font-normal">{t('step3.extraOptions.customizable')}</span>
                      )}
                    </div>
                    <div className="text-sm text-gray-500">
                      {formatMoney(option.price)}
                      {(commissionPercent ?? 0) > 0 && option.price > 0 && (
                        <span className="text-blue-600 ml-1">
                          {t('step3.extraOptions.customerPrice', { amount: formatMoney(customerPrice(option.price)) })}
                        </span>
                      )}
                    </div>
                  </span>
                  <Plus className="w-4 h-4" />
                </Button>
              ))}
            </div>
          </div>

          {/* Custom Option */}
          <div className="border rounded-lg p-4 bg-blue-50">
            <Label className="text-sm font-medium">{t('step3.extraOptions.addCustom')}</Label>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-2">
              <Input
                placeholder={t('step3.extraOptions.namePlaceholder')}
                value={customExtraName}
                onChange={(e) => setCustomExtraName(e.target.value)}
              />
              <Input
                type="number"
                placeholder={t('step3.extraOptions.pricePlaceholder')}
                min="0"
                step="0.01"
                value={customExtraPrice}
                onChange={(e) => setCustomExtraPrice(e.target.value)}
              />
              <Button
                onClick={addCustomExtraOption}
                disabled={!customExtraName.trim() || !customExtraPrice || extraOptions.length >= 10}
              >
                <Plus className="w-4 h-4 mr-2" />
                {t('step3.extraOptions.add')}
              </Button>
            </div>
          </div>

          {/* Current Extra Options */}
          {extraOptions.length > 0 && (
            <div className="space-y-3">
              <Label className="text-sm font-medium">{t('step3.extraOptions.current')}</Label>
              {extraOptions.map((option) => (
                <div key={option.id} className="p-3 border rounded-lg bg-white space-y-2">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words font-medium">{shown(option.name, option.isCustom)}</span>
                        {option.isCustom && (
                          <Badge variant="outline" className="text-xs">{t('step3.extraOptions.custom')}</Badge>
                        )}
                        {option.isCustomizable && (
                          <Badge variant="outline" className="text-xs bg-purple-50 text-purple-700 border-purple-200">{t('step3.extraOptions.customizable')}</Badge>
                        )}
                      </div>
                      {option.description && !option.isCustomizable && (
                        <p className="text-sm text-gray-600 mt-1">{shown(option.description, option.isCustom)}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="text-xs text-gray-500">€</span>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={option.price}
                          onChange={(e) => updateExtraOption(option.id, { price: parseNumericInput(e.target.value) || 0 })}
                          className="w-28 text-right"
                        />
                        {(commissionPercent ?? 0) > 0 && option.price > 0 && (
                          <span className="text-xs text-blue-600 whitespace-nowrap">
                            {t('step3.extraOptions.customerPriceInline', { amount: formatMoney(customerPrice(option.price)) })}
                          </span>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeExtraOption(option.id)}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                  {option.isCustomizable && (
                    <div className="pl-2 border-l-2 border-purple-200">
                      <Label className="text-xs text-purple-700">{t('step3.extraOptions.customDescriptionLabel')}</Label>
                      <Input
                        placeholder={t('step3.extraOptions.customDescriptionPlaceholder')}
                        value={option.customDescription || ''}
                        onChange={(e) => updateExtraOption(option.id, { customDescription: e.target.value })}
                        className="mt-1"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Terms and Conditions Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <FileText className="w-5 h-5" />
              <span>{t('step3.terms.title')}</span>
            </div>
            <Badge variant="outline">
              {termsConditions.length}/5
            </Badge>
          </CardTitle>
          <CardDescription>
            {t('step3.terms.description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Predefined Terms */}
          <div>
            <Label className="text-sm font-medium">{t('step3.terms.quickAdd')}</Label>
            <div className="grid grid-cols-1 gap-2 mt-2">
              {getPredefinedTerms().map((term, index) => (
                <Button
                  key={index}
                  variant="outline"
                  className={`h-auto justify-between gap-3 whitespace-normal p-3 text-left ${term.type === 'warning' ? 'border-yellow-300 bg-yellow-50' : ''}`}
                  onClick={() => addPredefinedTerm(term)}
                  disabled={termsConditions.some(t => t.name === term.name) || termsConditions.length >= 5}
                >
                  <div>
                    <div className="font-medium">
                      {shown(term.name)}
                      {term.type === 'warning' && <span className="ml-1 text-xs text-yellow-600">{t('step3.terms.warningSuffix')}</span>}
                    </div>
                    <div className="text-sm text-gray-500">{shown(term.description)}</div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end text-right">
                    {term.type !== 'warning' && term.cost > 0 && (
                      <div className="text-sm font-medium text-red-600">
                        {t('step3.terms.additionalCost', { amount: formatMoney(term.cost) })}
                      </div>
                    )}
                    <Plus className="w-4 h-4" />
                  </div>
                </Button>
              ))}
            </div>
          </div>

          {/* Custom Term */}
          <div className="border rounded-lg p-4 bg-blue-50">
            <Label className="text-sm font-medium">{t('step3.terms.addCustom')}</Label>
            <div className="space-y-3 mt-2">
              <Input
                placeholder={t('step3.terms.namePlaceholder')}
                value={customTermName}
                onChange={(e) => setCustomTermName(e.target.value)}
              />
              <Textarea
                placeholder={t('step3.terms.descriptionPlaceholder')}
                value={customTermDescription}
                onChange={(e) => setCustomTermDescription(e.target.value)}
                rows={2}
              />
              <div className="flex space-x-3">
                <Input
                  type="number"
                  placeholder={t('step3.terms.costPlaceholder')}
                  min="0"
                  step="0.01"
                  value={customTermCost}
                  onChange={(e) => setCustomTermCost(e.target.value)}
                  className="flex-1"
                />
                <Button
                  onClick={addCustomTerm}
                  disabled={!customTermName.trim() || !customTermDescription.trim() || termsConditions.length >= 5}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  {t('step3.terms.add')}
                </Button>
              </div>
            </div>
          </div>

          {/* Current Terms */}
          {termsConditions.length > 0 && (
            <div className="space-y-3">
              <Label className="text-sm font-medium">{t('step3.terms.current')}</Label>
              {termsConditions.map((term) => (
                <div key={term.id} className="border rounded-lg p-4 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words font-medium">{shown(term.name, term.isCustom)}</span>
                        {term.isCustom && (
                          <Badge variant="outline" className="text-xs">{t('step3.extraOptions.custom')}</Badge>
                        )}
                      </div>
                      <p className="text-sm text-gray-600 mb-3">{shown(term.description, term.isCustom)}</p>
                      {term.type === 'warning' && (
                        <Badge variant="outline" className="text-xs text-yellow-700 border-yellow-300 bg-yellow-50">{t('step3.terms.warning')}</Badge>
                      )}
                      {term.type !== 'warning' && (
                        <div className="flex items-center space-x-2">
                          <Label className="text-xs whitespace-nowrap">{t('step3.terms.costLabel')}</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={term.additionalCost ?? ''}
                            onChange={(e) => updateTerm(term.id, { additionalCost: parseNumericInput(e.target.value) })}
                            className="w-28 text-sm"
                            placeholder="0"
                          />
                        </div>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeTerm(term.id)}
                      className="text-red-500 hover:text-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Repeat-Buyer Discount */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Repeat className="w-5 h-5" />
            <span>{t('step3.repeatBuyer.title')}</span>
          </CardTitle>
          <CardDescription>
            {t('step3.repeatBuyer.description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center space-x-3">
            <input
              type="checkbox"
              id="repeat-buyer-toggle"
              checked={repeatBuyerDiscount.enabled}
              onChange={(e) => setRepeatBuyerDiscount(prev => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
            />
            <Label htmlFor="repeat-buyer-toggle" className="text-sm font-medium cursor-pointer">
              {t('step3.repeatBuyer.enable')}
            </Label>
          </div>

          {repeatBuyerDiscount.enabled && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pl-7 border-l-2 border-purple-200">
              <div className="space-y-2">
                <Label htmlFor="repeat-discount-pct">{t('step3.repeatBuyer.percentage')}</Label>
                <Input
                  id="repeat-discount-pct"
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  value={repeatBuyerDiscount.percentage}
                  onChange={(e) => {
                    const val = Math.min(20, Math.max(1, parseInt(e.target.value) || 1))
                    setRepeatBuyerDiscount(prev => ({ ...prev, percentage: val }))
                  }}
                />
                <p className="text-xs text-gray-500">{t('step3.repeatBuyer.percentageHint')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="repeat-min-bookings">{t('step3.repeatBuyer.minBookings')}</Label>
                <Input
                  id="repeat-min-bookings"
                  type="number"
                  min="1"
                  max="50"
                  value={repeatBuyerDiscount.minPreviousBookings}
                  onChange={(e) => {
                    const val = Math.max(1, parseInt(e.target.value) || 1)
                    setRepeatBuyerDiscount(prev => ({ ...prev, minPreviousBookings: val }))
                  }}
                />
                <p className="text-xs text-gray-500">{t('step3.repeatBuyer.minBookingsHint')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="repeat-max-cap">{t('step3.repeatBuyer.maxCap')}</Label>
                <Input
                  id="repeat-max-cap"
                  type="number"
                  min="0"
                  step="1"
                  value={repeatBuyerDiscount.maxDiscountAmount ?? ''}
                  onChange={(e) => {
                    const val = e.target.value ? parseNumericInput(e.target.value) : undefined
                    setRepeatBuyerDiscount(prev => ({ ...prev, maxDiscountAmount: val ?? null }))
                  }}
                  placeholder={t('step3.repeatBuyer.maxCapPlaceholder')}
                />
                <p className="text-xs text-gray-500">{t('step3.repeatBuyer.maxCapHint')}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Summary */}
      {(extraOptions.length > 0 || termsConditions.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>{t('step3.summary.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Extra Options Summary */}
              <div>
                <h4 className="font-medium mb-3">{t('step3.extraOptions.summaryTitle', { count: extraOptions.length })}</h4>
                {extraOptions.length === 0 ? (
                  <p className="text-sm text-gray-500">{t('step3.extraOptions.none')}</p>
                ) : (
                  <div className="space-y-2">
                    {extraOptions.map((option) => (
                      <div key={option.id} className="flex justify-between gap-3 text-sm">
                        <span>{shown(option.name, option.isCustom)}</span>
                        <span className="font-medium">
                          {formatMoney(option.price)}
                          {(commissionPercent ?? 0) > 0 && option.price > 0 && (
                            <span className="text-blue-600 ml-1 text-xs">
                              {t('step3.extraOptions.customerPrice', { amount: formatMoney(customerPrice(option.price)) })}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                    <div className="border-t pt-2 flex justify-between font-medium">
                      <span>{t('step3.extraOptions.totalLabel')}</span>
                      <span>
                        {formatMoney(extraOptionsTotal)}
                        {(commissionPercent ?? 0) > 0 && (
                          <span className="text-blue-600 ml-1 text-xs">
                            {t('step3.extraOptions.customerPrice', { amount: formatMoney(customerPrice(extraOptionsTotal)) })}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Terms Summary */}
              <div>
                <h4 className="font-medium mb-3">{t('step3.terms.summaryTitle', { count: termsConditions.length })}</h4>
                {termsConditions.length === 0 ? (
                  <p className="text-sm text-gray-500">{t('step3.terms.none')}</p>
                ) : (
                  <div className="space-y-2">
                    {termsConditions.map((term) => (
                      <div key={term.id} className="text-sm">
                        <div className="flex justify-between">
                          <span className="font-medium">
                            {shown(term.name, term.isCustom)}
                            {term.type === 'warning' && <span className="ml-1 text-xs text-yellow-600">{t('step3.terms.warningSuffix')}</span>}
                          </span>
                          {term.type !== 'warning' && term.additionalCost && term.additionalCost > 0 && (
                            <span className="text-red-600">
                              {t('step3.terms.additionalCost', { amount: formatMoney(term.additionalCost) })}
                            </span>
                          )}
                        </div>
                        <p className="text-gray-600 text-xs">{shown(term.description, term.isCustom)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
