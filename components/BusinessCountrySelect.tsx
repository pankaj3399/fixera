"use client"

import { useMemo } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EU_COUNTRIES, findCountry } from "@/lib/countries"
import { useFormatLocale } from "@/lib/i18n/useFormatLocale"

/**
 * Business country picker. Labels follow the site language; the stored value is
 * always the English name, which search, VAT and Stripe understand. A stored
 * country outside the list stays visible until another one is chosen.
 */
export default function BusinessCountrySelect({
  id,
  value,
  onChange,
  placeholder,
  className,
}: {
  id: string
  value: string
  onChange: (country: string) => void
  placeholder: string
  className?: string
}) {
  const { intl } = useFormatLocale()
  const options = useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([intl], { type: "region" })
    } catch {
      // Fall back to the English names.
    }
    return EU_COUNTRIES
      .map((country) => ({ ...country, label: names?.of(country.code) ?? country.name }))
      .sort((a, b) => a.label.localeCompare(b.label, intl))
  }, [intl])
  const known = findCountry(value)
  const other = known ? "" : value.trim()

  return (
    <Select value={known?.name ?? other} onValueChange={(country) => { if (country) onChange(country) }}>
      <SelectTrigger id={id} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {other && <SelectItem value={other}>{other}</SelectItem>}
        {options.map((country) => (
          <SelectItem key={country.code} value={country.name}>
            {country.flag} {country.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
