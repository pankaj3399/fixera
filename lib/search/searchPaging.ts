/**
 * Search result paging (FT4-4.1). The backend filters and SORTS the full
 * candidate set, then returns one page (`page`/`limit`, `total`,
 * `totalPages`). The search page starts at page 1 on every filter/sort/tab
 * change and appends the next server page on "Load more", so the order the
 * customer sees is always the server's global order.
 */
import type { ContentTranslations } from '@/lib/contentTranslations'

export const SEARCH_PAGE_SIZE = 20

export interface SearchPagination {
  total: number
  page: number
  limit: number
  totalPages: number
}

/** Append a page, never duplicating a card that is already shown. */
export function appendSearchPage<T extends { _id: string }>(shown: T[], next: T[]): T[] {
  const seen = new Set(shown.map((item) => item._id))
  return [...shown, ...next.filter((item) => item && !seen.has(item._id) && seen.add(item._id))]
}

export function mergeContentTranslations(
  previous: ContentTranslations | undefined,
  next: ContentTranslations | undefined,
): ContentTranslations | undefined {
  if (!previous) return next
  if (!next) return previous
  if (previous.locale !== next.locale) return next
  return { locale: next.locale, texts: { ...previous.texts, ...next.texts } }
}

/** Whether a "Load more" is offered: the server reports pages beyond the last one loaded. */
export function hasMoreSearchResults(pagination: SearchPagination, shownCount: number): boolean {
  if (!(pagination.total > 0)) return false
  return pagination.page < pagination.totalPages && shownCount < pagination.total
}

/** Normalise a server pagination block (missing/invalid values never yield NaN). */
export function readSearchPagination(raw: Partial<SearchPagination> | undefined, requestedPage: number, limit = SEARCH_PAGE_SIZE): SearchPagination {
  const num = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
  const total = num(raw?.total, 0)
  const pageLimit = num(raw?.limit, limit) || limit
  return {
    total,
    page: num(raw?.page, requestedPage) || requestedPage,
    limit: pageLimit,
    totalPages: num(raw?.totalPages, Math.ceil(total / pageLimit)),
  }
}

/**
 * Query string for the next "Load more" page: the SHOWN results' page-1 query
 * with only the page changed. Building it from the current filters let a
 * Load more during the filter debounce (or while the new page 1 was pending)
 * append the NEW query's page 2 to the OLD cards. Null until a page 1 loaded.
 */
export function loadMoreSearchParams(shownQuery: string | null, nextPage: number): URLSearchParams | null {
  if (!shownQuery) return null
  const params = new URLSearchParams(shownQuery)
  params.set('page', String(nextPage))
  return params
}
