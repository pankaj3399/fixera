import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

/** Equal, wrapping tabs on a phone, so none of them is hidden behind a sideways scroll. */
export const PHONE_TABS_TRIGGER = "h-full whitespace-normal px-2 py-2 text-xs leading-tight sm:whitespace-nowrap sm:px-3 sm:py-1.5 sm:text-sm"

export interface ActionNeededRowProps {
  severity: "warning" | "urgent"
  icon?: ReactNode
  title: ReactNode
  /** Short facts under the title (booking number, other party, date). */
  details?: Array<ReactNode | null | undefined | false>
  status?: { label: string; className?: string }
  /** What the user has to do. */
  action?: string
  /** Buttons: side by side over the full width on a phone, at the right on wider screens. */
  children: ReactNode
}

/** One line of the "Action needed" tab, shared by the customer and professional dashboards. */
export default function ActionNeededRow({ severity, icon, title, details = [], status, action, children }: ActionNeededRowProps) {
  const urgent = severity === "urgent"
  const shownDetails = details.filter(Boolean)
  return (
    <div
      data-testid="action-needed-row"
      className={cn(
        "flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-start sm:justify-between sm:p-4",
        urgent ? "border-red-200 bg-red-50/50" : "border-amber-200 bg-amber-50/50",
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="space-y-1">
          <div className="flex items-start gap-2 [&>svg]:mt-0.5 [&>svg]:shrink-0">
            {icon}
            <h3 className="min-w-0 break-words text-sm font-semibold text-slate-900">{title}</h3>
          </div>
          {shownDetails.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
              {shownDetails.map((detail, index) => (
                <span key={index} className="min-w-0 break-words">{detail}</span>
              ))}
            </div>
          )}
        </div>
        {(status || action) && (
          <div className="flex flex-wrap gap-2">
            {status && (
              <Badge variant="outline" className={cn("text-xs", status.className)}>
                {status.label}
              </Badge>
            )}
            {action && (
              <Badge
                variant="outline"
                className={cn(
                  "max-w-full whitespace-normal text-left text-xs",
                  urgent ? "border-red-200 bg-red-100 text-red-700" : "border-amber-200 bg-amber-100 text-amber-700",
                )}
              >
                {action}
              </Badge>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 gap-2 [&>*]:h-10 [&>*]:flex-1 sm:[&>*]:h-8 sm:[&>*]:flex-none">{children}</div>
    </div>
  )
}
