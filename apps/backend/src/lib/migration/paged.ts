import type { SourceCustomer, SourceOrder, StepProblem } from "./types"

/**
 * A source that reads customers and orders a page at a time (adr/0042 §9):
 * the run writes each page as it is read, never holding a list whole, and
 * resumes from the page it reached.
 */

/** One page of a paged list; `problems`: its records that could not be read. */
export interface PeoplePage<T> {
  /** 1-based. */
  page: number
  totalPages: number | null
  items: T[]
  problems: StepProblem[]
}

/** An order of a paged source, as its page read it. */
export interface PagedOrder {
  order: SourceOrder
  /** Its detail was cut to the archive's caps as read. */
  trimmed: boolean
  /** The guest who placed it (an account-less customer), when no account did. */
  guest: SourceCustomer | null
  /**
   * The order again with what costs a call of its own (refunds' dates,
   * notes): asked only for one the run writes. A refusal is the order's alone.
   */
  whole(): Promise<
    | { order: SourceOrder; trimmed: boolean; refused?: undefined }
    | { order?: undefined; trimmed?: undefined; refused: string }
  >
}

export interface PagedPeopleSource {
  /** Every customer, from page `from`. */
  customers(from: number): AsyncIterable<PeoplePage<SourceCustomer>>
  /** Orders changed after `after` (none: every order), from page `from`, oldest record first. */
  orders(from: number, after: Date | null): AsyncIterable<PeoplePage<PagedOrder>>
  /** Counts an order the archive refused or trimmed at the write (the source's not-moved tally). */
  told(what: "refused" | "trimmed", count?: number): void
}
