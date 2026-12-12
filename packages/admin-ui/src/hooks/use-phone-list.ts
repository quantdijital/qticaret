import { useEffect, useRef, useState } from "react"
import { useIsMobile } from "./use-mobile"

/** The phone list's next page: loaded as its end comes into view, or by its button. */
export interface LoadMore {
  /** More records wait after the ones shown. */
  hasMore: boolean
  /** The next page is on its way. */
  loading: boolean
  onLoadMore: () => void
}

interface PhoneListOptions<T> {
  /** This page's records (the list's answer); `undefined` while the first comes. */
  rows: T[] | undefined
  /** Zero-based, as the page's address holds it. */
  page: number
  pageSize: number
  /** How many records match in all. */
  count: number | undefined
  /** The answer shown is the previous page's, kept while this one loads. */
  stale: boolean
  /** The search and filters: another one starts the list afresh. */
  resetKey: string
  rowKey: (row: T) => string
  /** Opens a page (the list writes it into its address, as its pager does). */
  onPage: (page: number) => void
}

interface Loaded<T> {
  key: string
  pages: ReadonlyMap<number, T[]>
}

/**
 * A paged list read as one on a phone (spec §5): each page's records are
 * kept and the next one is added under them, so the list grows as it is
 * scrolled instead of a pager. Wider, the page's records as they are and
 * no `more`: the pager stays.
 *
 * The kept pages always run on from the first: a phone opened on a later
 * page (an address kept from a wider screen) goes back to the first, and a
 * page whose records changed on a refetch (pull to refresh) starts the
 * list again, so no older page is shown beside newer ones.
 */
export function usePhoneList<T>({
  rows,
  page,
  pageSize,
  count,
  stale,
  resetKey,
  rowKey,
  onPage,
}: PhoneListOptions<T>): { rows: T[] | undefined; more: LoadMore | undefined } {
  const phone = useIsMobile()
  const [loaded, setLoaded] = useState<Loaded<T>>({ key: resetKey, pages: new Map() })
  // Kept as the answers come (React's "adjust state while rendering"): another search starts again
  let current = loaded
  if (current.key !== resetKey) {
    current = { key: resetKey, pages: new Map() }
  }
  const held = current.pages.get(page)
  const follows = page === 0 || current.pages.has(page - 1)
  if (phone && rows && !stale && held !== rows && (held !== undefined || follows)) {
    // A new page joins the kept ones; one held already that came again changed (a refetch) starts afresh
    current = {
      key: resetKey,
      pages:
        held === undefined
          ? new Map(current.pages).set(page, rows)
          : page === 0
            ? new Map([[0, rows]])
            : new Map(),
    }
  }
  if (current !== loaded) {
    setLoaded(current)
  }
  // A page that does not follow the kept ones sends the list back to its first
  const detached = phone && page !== 0 && !current.pages.has(page) && !current.pages.has(page - 1)
  const openPage = useRef(onPage)
  useEffect(() => {
    openPage.current = onPage
  })
  useEffect(() => {
    if (detached) {
      openPage.current(0)
    }
  }, [detached])
  if (!phone) {
    return { rows, more: undefined }
  }
  const numbers = [...current.pages.keys()].sort((a, b) => a - b)
  if (numbers.length === 0) {
    return { rows, more: undefined }
  }
  const seen = new Set<string>()
  const all = numbers
    .flatMap((number) => current.pages.get(number) ?? [])
    .filter((row) => {
      const key = rowKey(row)
      if (seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    })
  const last = numbers[numbers.length - 1] ?? page
  const loading = stale || !current.pages.has(page)
  return {
    rows: all,
    more: {
      hasMore: count !== undefined && (last + 1) * pageSize < count,
      loading,
      onLoadMore: () => {
        if (!loading) {
          onPage(last + 1)
        }
      },
    },
  }
}
