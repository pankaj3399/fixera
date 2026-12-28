"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertCircle, CheckCircle2, Globe2, Loader2, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { getErrorMessage } from "@/lib/apiErrors"
import { cn } from "@/lib/utils"
import {
  adminGetCmsTranslationOverview,
  adminGetContentTranslationStatus,
  adminRunCmsTranslationBackfill,
  adminRunContentTranslationBackfill,
  revalidateAllPublicCms,
  type CmsTranslationOverview,
  type ContentTranslationStatus,
  type TranslationFailureGroup,
  type TranslationRunScope,
} from "@/lib/cms"

const POLL_MS = 5_000

const RUN_STARTED: Record<TranslationRunScope, string> = {
  all: "Checking everything and translating what is missing, outdated or failed, in the background.",
  missing: "Translating what is missing, in the background.",
  failed: "Retrying the failed translations in the background.",
}

const DEFAULT_DISABLED_REASON =
  "Auto-translation is disabled: AZURE_TRANSLATOR_KEY is not set on the API server."

/** True while a background run still has work queued or in flight. */
export function cmsBackfillActive(overview: CmsTranslationOverview | null): boolean {
  return Boolean(overview && overview.enabled && (overview.queued > 0 || overview.running > 0))
}

export function contentBackfillActive(status: ContentTranslationStatus | null): boolean {
  return Boolean(status && status.enabled && (status.pending > 0 || status.running > 0))
}

/** The causes of untranslated content, most frequent first, with the items to look at. */
export function TranslationReasons({
  title,
  groups,
  tone,
}: {
  title: string
  groups: TranslationFailureGroup[] | undefined
  tone: "failed" | "waiting"
}) {
  if (!groups?.length) return null
  return (
    <div
      className={cn(
        "mt-3 rounded-lg border px-3 py-2 text-xs",
        tone === "failed" ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900",
      )}
      data-testid={`translation-reasons-${tone}`}
    >
      <p className="font-semibold">{title}</p>
      <ul className="mt-1 space-y-2">
        {groups.map((group) => (
          <li key={`${group.code}|${group.reason}`} data-reason={group.code}>
            <p className="break-words">
              <strong>{group.count}×</strong> {group.reason}
            </p>
            <ul className="mt-0.5 list-disc space-y-0.5 pl-4 opacity-80">
              {group.examples.map((example, index) => (
                <li key={`${example.id ?? example.label}-${example.locale ?? ""}-${index}`} className="break-words">
                  {example.id ? (
                    <Link href={`/admin/cms/${encodeURIComponent(example.id)}/edit`} className="underline underline-offset-2">
                      {example.label}
                    </Link>
                  ) : (
                    example.label
                  )}
                  {example.locale ? ` (${languageName(example.locale)})` : ""}
                </li>
              ))}
              {group.count > group.examples.length && <li>and {group.count - group.examples.length} more</li>}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

const languageNames = new Intl.DisplayNames(["en"], { type: "language" })

function languageName(locale: string): string {
  try {
    return languageNames.of(locale) ?? locale
  } catch {
    return locale
  }
}

/** How many items lack a translation, in one sentence. */
export function CmsTranslationSummary({ sources, missing, failed }: { sources: number; missing: number; failed: number }) {
  if (missing === 0 && failed === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-700">
        <CheckCircle2 size={14} /> All {sources} items have every language.
      </span>
    )
  }
  if (missing === 0) {
    return (
      <span className="text-red-700">
        <strong>{failed}</strong> of {sources} items {failed === 1 ? "has" : "have"} a failed translation.
      </span>
    )
  }
  return (
    <>
      <strong>{missing}</strong> of {sources} items {missing === 1 ? "is" : "are"} missing a translation
      {failed > 0 && <span className="text-red-700">, {failed} failed</span>}.
    </>
  )
}

/** "Translate all", and the two runs that do only part of that. */
export function TranslationRunButtons({
  allLabel,
  missing,
  failed,
  busy,
  disabled,
  onRun,
}: {
  allLabel: string
  /** Undefined when the number is not known before a run. */
  missing: number | undefined
  failed: number
  busy: TranslationRunScope | null
  disabled: boolean
  onRun: (scope: TranslationRunScope) => void
}) {
  const buttons: Array<{ scope: TranslationRunScope; label: string; nothingToDo?: boolean }> = [
    { scope: "all", label: allLabel },
    { scope: "missing", label: missing ? `Translate missing (${missing})` : "Translate missing", nothingToDo: missing === 0 },
    { scope: "failed", label: failed ? `Retry failed (${failed})` : "Retry failed", nothingToDo: failed === 0 },
  ]
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {buttons.map(({ scope, label, nothingToDo }) => (
        <button
          key={scope}
          type="button"
          data-scope={scope}
          onClick={() => onRun(scope)}
          disabled={disabled || busy !== null || nothingToDo}
          className={cn(
            "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50",
            scope === "all" ? "bg-rose-500 text-white" : "border border-pink-200 bg-white text-rose-700 hover:bg-pink-50",
          )}
        >
          {busy === scope && <Loader2 size={12} className="animate-spin" />}
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * Site-wide auto-translation status for the Content Studio: whether the API
 * can translate at all (AZURE_TRANSLATOR_KEY), how much existing CMS content
 * still lacks a Dutch/French/English version, and the catalogue + project text
 * translation memory. Super admins can translate everything that exists, only
 * what is missing or only what failed, and see why it failed.
 */
export default function AutoTranslateOverview({ canRun }: { canRun: boolean }) {
  const [cms, setCms] = useState<CmsTranslationOverview | null>(null)
  const [content, setContent] = useState<ContentTranslationStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<{ card: "cms" | "content"; scope: TranslationRunScope } | null>(null)
  const wasCmsActive = useRef(false)
  // Bumped when a run starts, so loads that began earlier can't overwrite its state.
  const loadGeneration = useRef(0)
  // Set when a CMS run finished but the public-page flush hasn't succeeded yet.
  const pendingInvalidation = useRef(false)

  const flushPublicCms = useCallback(async () => {
    if (!pendingInvalidation.current) return
    try {
      await revalidateAllPublicCms()
      pendingInvalidation.current = false
    } catch (err) {
      // Stays pending: the next load (poll or Refresh) retries it.
      console.warn("CMS revalidation after translation failed", err)
    }
  }, [])

  const load = useCallback(async () => {
    const generation = loadGeneration.current
    const [cmsResult, contentResult] = await Promise.allSettled([
      adminGetCmsTranslationOverview(),
      adminGetContentTranslationStatus(),
    ])
    if (generation !== loadGeneration.current) return

    if (cmsResult.status === "fulfilled") {
      setCms(cmsResult.value)
      // A CMS run just finished: public pages are cached, flush them once.
      const active = cmsBackfillActive(cmsResult.value)
      if (wasCmsActive.current && !active) pendingInvalidation.current = true
      wasCmsActive.current = active
    }
    if (contentResult.status === "fulfilled") setContent(contentResult.value)

    const failed = [cmsResult, contentResult].find((r): r is PromiseRejectedResult => r.status === "rejected")
    setError(failed ? getErrorMessage(failed.reason, "Couldn't load the translation status.") : null)

    await flushPublicCms()
  }, [flushPublicCms])

  useEffect(() => {
    void load()
  }, [load])

  const polling = cmsBackfillActive(cms) || contentBackfillActive(content)
  useEffect(() => {
    if (!polling) return
    const timer = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(timer)
  }, [polling, load])

  const runCms = async (scope: TranslationRunScope) => {
    setBusy({ card: "cms", scope })
    try {
      const started = await adminRunCmsTranslationBackfill(scope)
      loadGeneration.current += 1
      setCms(started)
      wasCmsActive.current = true
      toast.success(RUN_STARTED[scope])
      setTimeout(() => void load(), 1_500)
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't start the translation."))
    } finally {
      setBusy(null)
    }
  }

  const runContent = async (scope: TranslationRunScope) => {
    setBusy({ card: "content", scope })
    try {
      const started = await adminRunContentTranslationBackfill(scope)
      loadGeneration.current += 1
      setContent(started)
      if (scope === "missing" && started.queued === 0) toast.info("No text is missing: everything is already translated, waiting or failed.")
      else toast.success(RUN_STARTED[scope])
      setTimeout(() => void load(), 1_500)
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't start the translation."))
    } finally {
      setBusy(null)
    }
  }

  const disabled = (cms && !cms.enabled) || (content && !content.enabled)
  const disabledReason = cms?.disabledReason || content?.disabledReason || DEFAULT_DISABLED_REASON

  return (
    <div className="mt-6 rounded-2xl border border-pink-200 bg-white/70 p-5 shadow-sm" data-testid="auto-translate-overview">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Globe2 size={16} className="mt-0.5 shrink-0 text-rose-500" />
          <div>
            <h2 className="text-sm font-semibold text-rose-900">Automatic translation (Dutch / French / English)</h2>
            <p className="text-xs text-rose-500">
              New and edited content is translated in the background. Use the buttons for older content and for
              translations that failed. &ldquo;Translate all&rdquo; covers missing, outdated and failed translations and leaves
              up-to-date and manual ones alone.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-md border border-pink-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-pink-50"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle size={14} className="mt-0.5 shrink-0 text-amber-600" />
          <span>{error}</span>
        </div>
      )}

      {disabled && (
        <div
          className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          data-testid="auto-translate-disabled"
        >
          <AlertCircle size={14} className="mt-0.5 shrink-0 text-red-600" />
          <div>
            <strong className="font-semibold">Auto-translate is disabled on the server.</strong> {disabledReason}{" "}
            Visitors see every blog, news item, FAQ and project in the language it was written in. Ask the developer
            to set <code>AZURE_TRANSLATOR_KEY</code> (and <code>AZURE_TRANSLATOR_REGION</code> if the Azure resource
            is regional) on the API deployment, then run the translation below.
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-pink-100 bg-white p-4" data-testid="auto-translate-cms">
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-400">Blogs, news, FAQ &amp; pages</div>
          {cms ? (
            <p className="mt-1 text-sm text-rose-900">
              <CmsTranslationSummary sources={cms.sources} missing={cms.missing} failed={cms.failed ?? 0} />
              {cmsBackfillActive(cms) && (
                <span className="ml-2 inline-flex items-center gap-1 text-xs text-rose-500">
                  <Loader2 size={12} className="animate-spin" /> translating ({cms.queued} queued)
                </span>
              )}
            </p>
          ) : (
            <p className="mt-1 text-xs text-rose-400">Loading…</p>
          )}
          {canRun && (
            <TranslationRunButtons
              allLabel="Translate all existing content"
              missing={cms?.missing ?? 0}
              failed={cms?.failed ?? 0}
              busy={busy?.card === "cms" ? busy.scope : null}
              disabled={!cms?.enabled || busy !== null || cmsBackfillActive(cms)}
              onRun={(scope) => void runCms(scope)}
            />
          )}
          <TranslationReasons title="Why translations failed" groups={cms?.failures} tone="failed" />
        </div>

        <div className="rounded-xl border border-pink-100 bg-white p-4" data-testid="auto-translate-content">
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-400">Service catalogue &amp; projects</div>
          {content ? (
            <p className="mt-1 text-sm text-rose-900">
              <strong>{content.done}</strong> texts translated
              {content.pending > 0 && <>, {content.pending} waiting</>}
              {content.failed > 0 && <span className="text-red-700">, {content.failed} failed</span>}.
              {contentBackfillActive(content) && !(content.running === 0 && content.waitingReasons?.length) && (
                <span className="ml-2 inline-flex items-center gap-1 text-xs text-rose-500">
                  <Loader2 size={12} className="animate-spin" /> translating
                </span>
              )}
            </p>
          ) : (
            <p className="mt-1 text-xs text-rose-400">Loading…</p>
          )}
          {canRun && (
            <TranslationRunButtons
              allLabel="Translate all services & projects"
              missing={undefined}
              failed={content?.failed ?? 0}
              busy={busy?.card === "content" ? busy.scope : null}
              disabled={!content?.enabled || busy !== null}
              onRun={(scope) => void runContent(scope)}
            />
          )}
          <TranslationReasons title="Why translations failed" groups={content?.failures} tone="failed" />
          <TranslationReasons title="Why texts are still waiting (retried automatically)" groups={content?.waitingReasons} tone="waiting" />
        </div>
      </div>
      {!canRun && (
        <p className="mt-3 text-[11px] text-rose-400">Only a super admin can translate all existing content at once.</p>
      )}
    </div>
  )
}
