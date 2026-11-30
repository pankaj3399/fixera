/**
 * Loads every page of a paginated bookings list for the personal calendar.
 *
 * - Follows the server's `totalPages` (a fixed 20-page stop used to drop
 *   bookings on page 21+ without telling anyone).
 * - A later page that fails throws, so the caller keeps the events it already
 *   shows and reports the error, instead of replacing them with page 1 only.
 * - A failed first page returns null (nothing loaded; the caller keeps its
 *   previous state, as before).
 * - The safety limit only guards a server that never stops reporting pages;
 *   hitting it throws instead of silently returning a partial calendar.
 */
export type BookingPage<T> = { ok: boolean; rows: T[]; totalPages?: number }

export class IncompleteBookingPagesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IncompleteBookingPagesError'
  }
}

export async function loadAllBookingPages<T>(
  fetchPage: (page: number) => Promise<BookingPage<T>>,
  { pageSize, safetyLimit = 500 }: { pageSize: number; safetyLimit?: number },
): Promise<T[] | null> {
  const rows: T[] = []
  for (let page = 1; ; page++) {
    if (page > safetyLimit) {
      throw new IncompleteBookingPagesError(`Stopped after ${safetyLimit} pages before the last page`)
    }
    const result = await fetchPage(page)
    if (!result.ok) {
      if (page === 1) return null
      throw new IncompleteBookingPagesError(`Bookings page ${page} failed to load`)
    }
    rows.push(...result.rows)
    const totalPages = Number(result.totalPages) || 1
    if (page >= totalPages || result.rows.length < pageSize) return rows
  }
}
