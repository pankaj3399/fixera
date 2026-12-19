'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { CalendarClock, CheckCircle, Loader2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import IntakeSlotPicker from '@/components/booking/IntakeSlotPicker'
import { useFormatLocale } from '@/lib/i18n/useFormatLocale'
import { useErrorMessage } from '@/lib/i18n/useErrorMessage'
import { authFetch } from '@/lib/utils'
import { formatIntakeWindow } from '@/lib/calendar/renovationEvents'
import {
  intakeRequestTimePassed,
  intakeViewState,
  pendingIntakeReschedule,
  type IntakeScheduleView,
  type IntakeSlotSelection,
} from '@/lib/booking/renovationIntake'

interface RenovationIntakeCardProps {
  booking: { _id: string; status?: string | null; intakeSchedule?: IntakeScheduleView }
  viewerRole: 'customer' | 'professional'
  /** Reload the booking after an action. */
  onChanged: () => Promise<unknown> | void
  /** Professional declined the intake and accepted the RFQ: open the quotation wizard. */
  onQuotationStart?: () => void
  /** Professional rejects the RFQ (reason dialog of the page). */
  onReject?: () => void
}

type Panel = 'none' | 'reschedule' | 'cancel'

/**
 * Renovation RFQ intake meeting on the booking page (Notion "Renovation RFQ"
 * 1c), for both roles: the professional answers the intake request; an
 * accepted intake can be cancelled or moved until it starts.
 */
export default function RenovationIntakeCard({ booking, viewerRole, onChanged, onQuotationStart, onReject }: RenovationIntakeCardProps) {
  const t = useTranslations('bookings')
  const getErrorText = useErrorMessage()
  const { intl } = useFormatLocale()
  const [busy, setBusy] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('none')
  const [reason, setReason] = useState('')
  const [slot, setSlot] = useState<IntakeSlotSelection | null>(null)
  const [slotsReloadKey, setSlotsReloadKey] = useState(0)

  const intake = booking.intakeSchedule
  const state = intakeViewState(booking)
  if (!intake || !state) return null
  const isPro = viewerRole === 'professional'
  // A request left unanswered past its time can no longer be accepted.
  const requestTimePassed = intakeRequestTimePassed(booking)
  const pending = pendingIntakeReschedule(intake)
  const intakeWindow = formatIntakeWindow(intake, intl)
  const pendingWindow = pending
    ? formatIntakeWindow({ startDate: pending.startDate, endDate: pending.endDate, timeZone: intake.timeZone }, intl)
    : null
  const base = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/bookings/${booking._id}/intake`

  const post = async (key: string, path: string, body: Record<string, unknown>, success: string) => {
    setBusy(key)
    try {
      const response = await authFetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) {
        if (result?.error?.code === 'INTAKE_SLOT_TAKEN') {
          setSlot(null)
          setSlotsReloadKey((value) => value + 1)
        }
        toast.error(getErrorText(result, t('intake.toasts.failed')))
        return false
      }
      toast.success(success)
      setPanel('none')
      setReason('')
      setSlot(null)
      await onChanged()
      return true
    } catch (error) {
      toast.error(getErrorText(error, t('intake.toasts.failed')))
      return false
    } finally {
      setBusy(null)
    }
  }

  const statusBadge = {
    requested: { label: t('intake.status.requested'), className: 'bg-amber-50 text-amber-800 border-amber-200' },
    upcoming: { label: t('intake.status.accepted'), className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    started: { label: t('intake.status.started'), className: 'bg-blue-50 text-blue-800 border-blue-200' },
    cancelled: { label: t('intake.status.cancelled'), className: 'bg-gray-100 text-gray-700 border-gray-200' },
  }[state]

  const cancelledText = intake.cancellationKind === 'declined'
    ? t('intake.cancelledDeclined')
    : intake.cancellationKind === 'rejected'
      ? t('intake.cancelledRejected')
      : t('intake.cancelledCancelled')

  return (
    <div className='rounded-lg border border-indigo-200 bg-gradient-to-r from-indigo-50 to-sky-50 p-4 space-y-3' data-testid='renovation-intake-card'>
      <div className='flex flex-wrap items-start justify-between gap-2'>
        <div className='flex items-start gap-2'>
          <CalendarClock className='mt-0.5 h-5 w-5 text-indigo-600' />
          <div>
            <h3 className='text-sm font-semibold text-indigo-900'>{t('intake.title')}</h3>
            {intakeWindow && <p className='text-sm text-indigo-800'>{intakeWindow}</p>}
          </div>
        </div>
        <Badge variant='outline' className={statusBadge.className}>{statusBadge.label}</Badge>
      </div>

      {state === 'requested' && (
        isPro ? (
          <div className='space-y-3'>
            <p className='text-xs text-indigo-800'>{requestTimePassed ? t('intake.requestedProTimePassed') : t('intake.requestedPro')}</p>
            <div className='flex flex-wrap gap-2'>
              {!requestTimePassed && (
                <Button
                  size='sm'
                  className='bg-indigo-600 text-white hover:bg-indigo-700'
                  disabled={busy !== null}
                  onClick={() => post('accept', '/respond', { action: 'accept' }, t('intake.toasts.accepted'))}
                >
                  {busy === 'accept' ? <Loader2 className='mr-2 h-4 w-4 animate-spin' /> : <CheckCircle className='mr-2 h-4 w-4' />}
                  {t('intake.actions.accept')}
                </Button>
              )}
              <Button
                size='sm'
                variant='outline'
                disabled={busy !== null}
                onClick={async () => {
                  const ok = await post('decline', '/respond', { action: 'decline' }, t('intake.toasts.declined'))
                  if (ok) onQuotationStart?.()
                }}
              >
                {busy === 'decline' && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
                {t('intake.actions.declineAndQuote')}
              </Button>
              {onReject && (
                <Button
                  size='sm'
                  variant='outline'
                  className='border-red-300 text-red-600 hover:bg-red-50'
                  disabled={busy !== null}
                  onClick={onReject}
                >
                  <XCircle className='mr-2 h-4 w-4' />
                  {t('intake.actions.reject')}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className='text-xs text-indigo-800'>{t('intake.requestedCustomer')}</p>
        )
      )}

      {state === 'upcoming' && (
        <div className='space-y-3'>
          <p className='text-xs text-indigo-800'>
            {isPro ? t('intake.upcomingPro') : t('intake.upcomingCustomer')}
          </p>

          {pending && pending.requestedByRole === viewerRole && (
            <div className='rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900'>
              {t('intake.reschedulePendingMine', { time: pendingWindow || '' })}
            </div>
          )}

          {pending && pending.requestedByRole !== viewerRole && (
            <div className='space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900'>
              <p className='font-medium'>
                {pending.requestedByRole === 'customer'
                  ? t('intake.reschedulePendingFromCustomer', { time: pendingWindow || '' })
                  : t('intake.reschedulePendingFromProfessional', { time: pendingWindow || '' })}
              </p>
              {pending.reason && <p>{t('intake.reasonLabel', { reason: pending.reason })}</p>}
              <div className='flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  disabled={busy !== null}
                  onClick={() => post('rescheduleAccept', '/reschedule/respond', { action: 'accept' }, t('intake.toasts.rescheduleAccepted'))}
                >
                  {busy === 'rescheduleAccept' && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
                  {t('intake.actions.acceptNewTime')}
                </Button>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={busy !== null}
                  onClick={() => post('rescheduleDecline', '/reschedule/respond', { action: 'decline' }, t('intake.toasts.rescheduleDeclined'))}
                >
                  {busy === 'rescheduleDecline' && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
                  {t('intake.actions.keepTime')}
                </Button>
              </div>
            </div>
          )}

          {!pending && panel === 'none' && (
            <div className='flex flex-wrap gap-2'>
              <Button size='sm' variant='outline' disabled={busy !== null} onClick={() => setPanel('reschedule')}>
                {t('intake.actions.requestNewTime')}
              </Button>
              <Button
                size='sm'
                variant='outline'
                className='border-red-300 text-red-600 hover:bg-red-50'
                disabled={busy !== null}
                onClick={() => setPanel('cancel')}
              >
                {t('intake.actions.cancel')}
              </Button>
            </div>
          )}

          {panel === 'reschedule' && (
            <div className='space-y-3 rounded-md border bg-white p-3'>
              <p className='text-sm font-medium'>{t('intake.rescheduleTitle')}</p>
              <IntakeSlotPicker slotsUrl={`${base}/slots`} value={slot} onChange={setSlot} reloadKey={slotsReloadKey} />
              <div>
                <Label htmlFor='intake-reschedule-reason' className='text-xs'>{t('intake.reasonOptional')}</Label>
                <Textarea id='intake-reschedule-reason' rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
              </div>
              <div className='flex gap-2'>
                <Button
                  size='sm'
                  disabled={busy !== null || !slot}
                  onClick={() => slot && post('reschedule', '/reschedule', {
                    date: slot.date,
                    startTime: slot.startTime,
                    reason: reason.trim() || undefined,
                  }, t('intake.toasts.rescheduleRequested'))}
                >
                  {busy === 'reschedule' && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
                  {t('intake.actions.sendRequest')}
                </Button>
                <Button size='sm' variant='outline' disabled={busy !== null} onClick={() => { setPanel('none'); setSlot(null) }}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}

          {panel === 'cancel' && (
            <div className='space-y-3 rounded-md border border-red-200 bg-white p-3'>
              <p className='text-sm'>{isPro ? t('intake.cancelConfirmPro') : t('intake.cancelConfirmCustomer')}</p>
              <div>
                <Label htmlFor='intake-cancel-reason' className='text-xs'>{t('intake.reasonOptional')}</Label>
                <Textarea id='intake-cancel-reason' rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
              </div>
              <div className='flex gap-2'>
                <Button
                  size='sm'
                  variant='destructive'
                  disabled={busy !== null}
                  onClick={() => post('cancel', '/cancel', { reason: reason.trim() || undefined }, t('intake.toasts.cancelled'))}
                >
                  {busy === 'cancel' && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
                  {t('intake.actions.confirmCancel')}
                </Button>
                <Button size='sm' variant='outline' disabled={busy !== null} onClick={() => setPanel('none')}>
                  {t('intake.actions.back')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {state === 'started' && (
        <p className='text-xs text-indigo-800'>{isPro ? t('intake.startedPro') : t('intake.startedCustomer')}</p>
      )}

      {state === 'cancelled' && (
        <div className='space-y-1 text-xs text-gray-700'>
          <p>{cancelledText}</p>
          {intake.cancellationKind === 'cancelled' && intake.cancellationReason && (
            <p>{t('intake.reasonLabel', { reason: intake.cancellationReason })}</p>
          )}
          {isPro && booking.status === 'rfq' && <p>{t('intake.cancelledNextStepPro')}</p>}
        </div>
      )}
    </div>
  )
}
