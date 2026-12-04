import { randomBytes } from "node:crypto"
import { TransportRefusal } from "../../clients/transport"
import type { Transport } from "../../clients/transport"
import { isSafeFetchError } from "../../security"

/**
 * What the shared HTTP client does not hand back but WooCommerce's reader
 * needs: a list's paging headers (`X-WP-Total`, `X-WP-TotalPages`), the
 * answer's size, and why the transport refused a call (a redirect is the
 * owner's address to fix). Each call is tagged with an id in a header the
 * wrapper takes off before anything is sent; the outcome is kept under it
 * for the caller to take, once. A call given up before its transport
 * settled (an abort, the client's backstop) leaves nothing behind.
 *
 * The site is the owner's, not a provider of ours: our request id
 * (`x-request-id`, which the shared client adds) is not sent to it.
 */

export const CALL_HEADER = "x-qt-woocommerce-call"
// Headers that never leave for the owner's site
const KEPT_HOME = new Set([CALL_HEADER, "x-request-id"])

export interface Observed {
  total: number | null
  totalPages: number | null
  /** The answer's size in bytes; 0 for a refused call. */
  bytes: number
  /** The SSRF rule that refused the call (`redirect_not_allowed`, `address_not_allowed`). */
  refusal: string | null
}

// A header holds a count, nothing else: anything bent is no count
const count = (value: string | null): number | null =>
  value !== null && /^\d{1,9}$/.test(value.trim()) ? Number(value.trim()) : null

const reasonOf = (error: TransportRefusal): string => {
  const cause: unknown = error.cause
  if (isSafeFetchError(cause)) {
    return cause.reason
  }
  return /^refused: ([a-z_]{1,40})$/.exec(error.message)?.[1] ?? "refused"
}

export function observedTransport(inner: Transport) {
  const outcomes = new Map<string, Observed>()
  // Calls at the transport now, and those of them already taken: a late outcome is dropped
  const running = new Set<string>()
  const abandoned = new Set<string>()

  const keep = (id: string | undefined, outcome: Observed) => {
    if (id === undefined) {
      return
    }
    running.delete(id)
    if (abandoned.delete(id)) {
      return
    }
    outcomes.set(id, outcome)
  }

  const transport: Transport = async (request) => {
    const id = request.headers[CALL_HEADER]
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(([name]) => !KEPT_HOME.has(name.toLowerCase()))
    )
    if (id !== undefined) {
      running.add(id)
    }
    try {
      const response = await inner({ ...request, headers })
      keep(id, {
        total: count(response.header("x-wp-total")),
        totalPages: count(response.header("x-wp-totalpages")),
        bytes: Buffer.byteLength(response.text, "utf8"),
        refusal: null,
      })
      return response
    } catch (error) {
      keep(id, {
        total: null,
        totalPages: null,
        bytes: 0,
        refusal: error instanceof TransportRefusal ? reasonOf(error) : null,
      })
      throw error
    }
  }

  return {
    transport,
    /** A fresh id for one call's header. */
    tag: (): string => randomBytes(8).toString("hex"),
    /** The call's outcome, forgotten once taken; a call still running is abandoned. */
    take: (id: string): Observed | undefined => {
      const outcome = outcomes.get(id)
      if (outcome === undefined && running.has(id)) {
        abandoned.add(id)
      }
      outcomes.delete(id)
      return outcome
    },
    /** Outcomes and abandoned ids held now (tests: nothing is left behind). */
    held: (): number => outcomes.size + running.size + abandoned.size,
  }
}
