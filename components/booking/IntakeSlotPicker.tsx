'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DayPicker } from 'react-day-picker'
import 'react-day-picker/dist/style.css'
import { addMonths, endOfMonth, startOfMonth } from 'date-fns'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFormatLocale } from '@/lib/i18n/useFormatLocale'
import { authFetch } from '@/lib/utils'
import { calendarDateFromKey, calendarDateKey } from '@/lib/calendar/calendarDateKey'
import type { IntakeSlot, IntakeSlotSelection, IntakeSlotsResponse } from '@/lib/booking/renovationIntake'

interface IntakeSlotPickerProps {
  /** GET endpoint returning IntakeSlotsResponse (public project or booking intake slots). */
  slotsUrl: string
  value: IntakeSlotSelection | null
  onChange: (value: IntakeSlotSelection | null) => void
  /** Reports whether the package has an intake to plan at all. */
  onAvailability?: (hasIntake: boolean) => void
  /** Bump to reload, e.g. after the picked slot was taken. */
  reloadKey?: number
}

const MONTHS_AHEAD = 5

/**
 * Renovation intake slot picker (Notion "Renovation RFQ" 1b): a calendar of
 * the days on which the whole intake team is free, then that day's start
 * times. Dates and times are the professional's (the intake team's) zone.
 */
export default function IntakeSlotPicker({ slotsUrl, value, onChange, onAvailability, reloadKey = 0 }: IntakeSlotPickerProps) {
  const t = useTranslations('projectBooking')
  const { intl, dateFns } = useFormatLocale()
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [data, setData] = useState<IntakeSlotsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let cancelled = false
    const from = calendarDateKey(month)
    const days = endOfMonth(month).getDate()
    const separator = slotsUrl.includes('?') ? '&' : '?'
    setLoading(true)
    setFailed(false)
    authFetch(`${slotsUrl}${separator}from=${from}&days=${days}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as IntakeSlotsResponse | null
        if (cancelled) return
        if (!response.ok || !body?.success) {
          setFailed(true)
          return
        }
        setData(body)
        onAvailability?.(body.hasIntake === true)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // onAvailability is a callback prop; reloading on its identity would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotsUrl, month, reloadKey, retry])

  const days = useMemo(() => data?.days ?? [], [data])
  const available = useMemo(() => new Set(days.map((day) => day.date)), [days])
  const timeZone = data?.timeZone || value?.timeZone || 'Europe/Brussels'

  // A reload without the picked slot (taken meanwhile) clears the pick.
  useEffect(() => {
    if (!value || loading || !data?.days) return
    if (value.date.slice(0, 7) !== calendarDateKey(month).slice(0, 7)) return
    const day = data.days.find((entry) => entry.date === value.date)
    const stillFree = day && (data.mode === 'days' || day.slots.some((slot) => slot.startTime === value.startTime))
    if (!stillFree) onChange(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, loading])

  if (data && data.hasIntake === false) return null

  const selectedDay = value ? days.find((day) => day.date === value.date) : undefined
  const timeLabel = (iso: string) =>
    new Intl.DateTimeFormat(intl, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
  const pickSlot = (date: string, slot?: IntakeSlot) =>
    onChange({ date, startTime: slot?.startTime, startDate: slot?.startDate, endDate: slot?.endDate, timeZone })

  return (
    <div className='space-y-4'>
      <div className='relative rounded-lg border bg-white p-4'>
        <DayPicker
          mode='single'
          locale={dateFns}
          month={month}
          onMonthChange={(next) => setMonth(startOfMonth(next))}
          startMonth={startOfMonth(new Date())}
          endMonth={addMonths(startOfMonth(new Date()), MONTHS_AHEAD)}
          selected={value ? calendarDateFromKey(value.date) : undefined}
          onSelect={(date) => {
            if (!date) return
            const key = calendarDateKey(date)
            if (!available.has(key)) return
            pickSlot(key)
          }}
          disabled={(date) => loading || !available.has(calendarDateKey(date))}
          modifiersStyles={{
            selected: { backgroundColor: '#3b82f6', color: 'white', fontWeight: 'bold' },
            disabled: { opacity: 0.3, cursor: 'not-allowed' },
          }}
        />
        {loading && (
          <div className='absolute inset-0 flex items-center justify-center bg-white/70 text-sm text-gray-600'>
            <Loader2 className='mr-2 h-4 w-4 animate-spin' />
            {t('intake.loading')}
          </div>
        )}
        {!loading && failed && (
          <div className='mt-2 flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900'>
            <span>{t('intake.loadFailed')}</span>
            <Button type='button' size='sm' variant='outline' onClick={() => setRetry((count) => count + 1)}>
              {t('intake.retry')}
            </Button>
          </div>
        )}
        {!loading && !failed && days.length === 0 && (
          <p className='mt-2 text-sm text-gray-600'>{t('intake.noSlotsInMonth')}</p>
        )}
        <p className='mt-2 text-xs text-gray-500'>{t('intake.timeZoneNote', { timeZone })}</p>
      </div>

      {value && data?.mode === 'hours' && selectedDay && (
        <div className='space-y-2'>
          <p className='text-sm font-medium'>{t('intake.selectTime')}</p>
          <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
            {selectedDay.slots.map((slot) => {
              const active = value.startTime === slot.startTime
              return (
                <Button
                  key={slot.startTime}
                  type='button'
                  variant={active ? 'default' : 'outline'}
                  aria-pressed={active}
                  onClick={() => pickSlot(selectedDay.date, slot)}
                >
                  {timeLabel(slot.startDate)} - {timeLabel(slot.endDate)}
                </Button>
              )
            })}
          </div>
        </div>
      )}

      {value && data?.mode === 'days' && data.duration && (
        <p className='text-sm text-gray-600'>{t('intake.durationDays', { count: data.duration.value })}</p>
      )}
    </div>
  )
}
