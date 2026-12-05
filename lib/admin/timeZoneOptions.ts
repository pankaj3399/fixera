/**
 * Options for the admin availability time zone select (round 5, Final
 * Touches Part 4 item 9a): every IANA zone the browser knows, labelled with
 * its current UTC offset ("Europe/Brussels (UTC+01:00)"). The browser zone
 * and the saved zone are always included, even when the runtime cannot list
 * zones.
 */

const FALLBACK_TIME_ZONES = [
  'UTC',
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/Brussels',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Luxembourg',
  'Europe/Madrid',
  'Europe/Paris',
  'Europe/Rome',
  'America/New_York',
  'Asia/Dubai',
]

export interface TimeZoneOption {
  value: string
  label: string
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format()
    return true
  } catch {
    return false
  }
}

/** "+01:00" style offset of a zone at `at`. */
export function timeZoneOffsetLabel(timeZone: string, at: Date = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((entry) => entry.type === 'timeZoneName')?.value
    // "GMT+01:00", or "GMT" for UTC itself.
    if (!part || part === 'GMT') return '+00:00'
    return part.replace(/^GMT/, '')
  } catch {
    return ''
  }
}

function supportedTimeZones(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
  try {
    const zones = intl.supportedValuesOf?.('timeZone')
    if (Array.isArray(zones) && zones.length > 0) return zones
  } catch {
    // Older runtimes: fall back to the short list.
  }
  return FALLBACK_TIME_ZONES
}

export function buildTimeZoneOptions(
  include: Array<string | null | undefined> = [],
  at: Date = new Date(),
): TimeZoneOption[] {
  const zones = new Set<string>(supportedTimeZones())
  zones.add('UTC')
  for (const zone of include) {
    if (isValidTimeZone(zone)) zones.add(zone)
  }
  return [...zones]
    .sort((a, b) => a.localeCompare(b))
    .map((zone) => {
      const offset = timeZoneOffsetLabel(zone, at)
      return { value: zone, label: offset ? `${zone} (UTC${offset})` : zone }
    })
}

/**
 * Zone the admin availability form starts with: the saved zone, else the
 * browser zone. A missing value is never shown as "UTC" (the old default).
 */
export function initialAdminTimeZone(saved: unknown, browser: string): string {
  if (isValidTimeZone(saved)) return saved
  return isValidTimeZone(browser) ? browser : 'UTC'
}
