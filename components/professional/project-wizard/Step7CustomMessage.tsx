'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Mail,
  Eye,
  RotateCcw,
  Sparkles,
  User,
  Calendar,
  MapPin,
  MessageCircle,
  Info,
  CheckCircle
} from "lucide-react"
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useCatalogNames } from '@/lib/catalog/catalogNames'

interface ProjectData {
  customConfirmationMessage?: string
  title?: string
  service?: string
  category?: string
}

interface Step7Props {
  data: ProjectData
  onChange: (data: ProjectData) => void
  onValidate: (isValid: boolean) => void
}

export default function Step7CustomMessage({ data, onChange, onValidate }: Step7Props) {
  const t = useTranslations('projectWizardSteps')
  const { serviceName } = useCatalogNames()
  const [customMessage, setCustomMessage] = useState<string>(data.customConfirmationMessage || '')
  const [isPreviewMode, setIsPreviewMode] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)

  useEffect(() => {
    onChange({ ...data, customConfirmationMessage: customMessage })
    // Custom message is optional, so always valid
    onValidate(true)
  }, [customMessage])

  const generateMessage = async () => {
    setIsGenerating(true)
    try {
      // Simulate AI generation - in real app, call AI API
      await new Promise(resolve => setTimeout(resolve, 1500))

      const title = data.title || serviceName(data.service) || t('step7.fallbackTitle')
      setCustomMessage(`${t('step7.generatedTitle', { title })}\n\n${t('step7.templateMessage')}`)
      toast.success(t('step7.generatedSuccess'))
    } catch {
      toast.error(t('step7.generateFailed'))
    }
    setIsGenerating(false)
  }

  const useTemplate = () => {
    setCustomMessage(t('step7.templateMessage'))
    toast.success(t('step7.templateApplied'))
  }

  const clearMessage = () => {
    setCustomMessage('')
    toast.success(t('step7.messageCleared'))
  }

  const previewMessage = () => {
    setIsPreviewMode(true)
  }

  const exitPreview = () => {
    setIsPreviewMode(false)
  }

  const renderPreview = () => {
    if (!customMessage.trim()) {
      return (
        <div className="text-center py-8 text-gray-500">
          <Mail className="w-12 h-12 mx-auto mb-4 text-gray-300" />
          <p>{t('step7.noMessageToPreview')}</p>
          <p className="text-sm">{t('step7.defaultSystemMessage')}</p>
        </div>
      )
    }

    return (
      <div className="bg-white border rounded-lg overflow-hidden">
        {/* Email Header Simulation */}
        <div className="bg-gray-50 border-b p-4">
          <div className="flex items-center space-x-2 text-sm text-gray-600">
            <User className="w-4 h-4" />
            <span>{t('step7.previewFrom')}</span>
          </div>
          <div className="flex items-center space-x-2 text-sm text-gray-600 mt-1">
            <Mail className="w-4 h-4" />
            <span>{t('step7.previewTo')}</span>
          </div>
          <div className="flex items-center space-x-2 text-sm text-gray-600 mt-1">
            <span className="font-medium">
              {t('step7.previewSubject', { title: data.title || t('step7.fallbackTitle') })}
            </span>
          </div>
        </div>

        {/* Message Body */}
        <div className="p-6">
          <div className="whitespace-pre-wrap text-gray-800 leading-relaxed">
            {customMessage}
          </div>

          {/* System Info Footer */}
          <div className="mt-8 pt-6 border-t border-gray-200">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <h4 className="font-medium text-blue-900 mb-2">{t('step7.bookingDetails')}</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-blue-800">
                <div className="flex items-center space-x-2">
                  <Calendar className="w-4 h-4" />
                  <span>{t('step7.bookingId')}</span>
                </div>
                <div className="flex items-center space-x-2">
                  <MapPin className="w-4 h-4" />
                  <span>
                    {t('step7.previewService', { service: serviceName(data.service) || t('step7.fallbackService') })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (isPreviewMode) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center space-x-2">
                <Eye className="w-5 h-5" />
                <span>{t('step7.previewTitle')}</span>
              </CardTitle>
              <Button variant="outline" onClick={exitPreview}>
                <RotateCcw className="w-4 h-4 mr-2" />
                {t('step7.backToEdit')}
              </Button>
            </div>
            <CardDescription>
              {t('step7.previewDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {renderPreview()}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <MessageCircle className="w-5 h-5" />
            <span>{t('step7.title')}</span>
          </CardTitle>
          <CardDescription>
            {t('step7.description')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-600">
              {customMessage.trim() ? t('step7.configuredStatus') : t('step7.defaultStatus')}
            </div>
            <div className="flex space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={generateMessage}
                disabled={isGenerating}
              >
                {isGenerating ? (
                  <Sparkles className="w-4 h-4 mr-2 animate-pulse" />
                ) : (
                  <Sparkles className="w-4 h-4 mr-2" />
                )}
                {isGenerating ? t('step7.generating') : t('step7.generate')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={useTemplate}
              >
                {t('step7.useTemplate')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Info Card */}
      <Card className="border-blue-200 bg-blue-50">
        <CardContent className="p-4">
          <div className="flex items-start space-x-3">
            <Info className="w-5 h-5 text-blue-600 mt-0.5" />
            <div>
              <h4 className="font-medium text-blue-800">{t('step7.infoTitle')}</h4>
              <p className="text-sm text-blue-700 mt-1">
                {t('step7.infoBody')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Message Editor */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            <span>{t('step7.editorTitle')}</span>
            <div className="flex space-x-2">
              {customMessage.trim() && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={previewMessage}
                >
                  <Eye className="w-4 h-4 mr-2" />
                  {t('step7.preview')}
                </Button>
              )}
              {customMessage.trim() && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearMessage}
                  className="text-red-600 hover:text-red-700"
                >
                  {t('step7.clear')}
                </Button>
              )}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="confirmationMessage">
              {t('step7.messageLabel')}
            </Label>
            <Textarea
              id="confirmationMessage"
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder={t('step7.messagePlaceholder')}
              className="min-h-[300px] font-mono text-sm"
              maxLength={1000}
            />
            <div className="flex justify-between items-center mt-2">
              <p className="text-sm text-gray-500">
                {t('common.characters', { count: customMessage.length, max: 1000 })}
              </p>
              {customMessage.length > 800 && (
                <Badge variant="secondary" className="text-xs">
                  {t('step7.gettingLong')}
                </Badge>
              )}
            </div>
          </div>

          {/* Tips */}
          <div className="bg-gray-50 border rounded-lg p-4">
            <h4 className="font-medium text-gray-900 mb-3">{t('step7.tipsTitle')}</h4>
            <ul className="space-y-2 text-sm text-gray-700">
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip1')}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip2')}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip3')}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip4')}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip5')}</span>
              </li>
              <li className="flex items-start space-x-2">
                <CheckCircle className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>{t('step7.tip6')}</span>
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Template Preview */}
      {!customMessage.trim() && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('step7.defaultPreviewTitle')}</CardTitle>
            <CardDescription>
              {t('step7.defaultPreviewDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="bg-gray-50 border rounded-lg p-4">
              <div className="whitespace-pre-wrap text-sm text-gray-700">
                {t('step7.defaultMessage', { title: data.title || t('step7.fallbackMessageTitle') })}
              </div>
            </div>
            <div className="mt-4 text-center">
              <Button onClick={useTemplate} variant="outline">
                {t('step7.customize')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Summary */}
      {customMessage.trim() && (
        <Card className="bg-green-50 border-green-200">
          <CardHeader>
            <CardTitle className="text-lg text-green-800">{t('step7.summaryTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div>
                <div className="font-medium text-green-800">{t('step7.messageLength')}</div>
                <div className="text-green-700">{t('step7.charactersCount', { count: customMessage.length })}</div>
              </div>
              <div>
                <div className="font-medium text-green-800">{t('step7.readTime')}</div>
                <div className="text-green-700">
                  {t('step7.readTimeValue', { count: Math.ceil(customMessage.split(' ').length / 200) })}
                </div>
              </div>
              <div>
                <div className="font-medium text-green-800">{t('step7.status')}</div>
                <div className="text-green-700">{t('step7.readyToUse')}</div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}