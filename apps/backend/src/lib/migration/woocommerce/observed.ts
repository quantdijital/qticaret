import { randomBytes } from "node:crypto"
import { TransportRefusal } from "../../clients/transport"
import type { Transport } from "../../clients/transport"
import { isSafeFetchError } from "../../security"

/**
 * What the shared HTTP client does not hand back but WooCommerce's reader
 * needs: a list's paging headers (`X-WP-Total`, `X-WP-TotalPages`) and why
 * the transport refused a call (a redirect is the owner's address to fix,
 * a private address is not). Each call is tagged with an id in a header
 * the wrapper takes off before anything is sent; the outcome is kept under
 * it for the caller to take, once.
 */

export const CALL_HEADER = "x-qt-woocommerce-call"

export interface Observed {
  total: number | null
  totalPages: number | null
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

  const transport: Transport = async (request) => {
    const { [CALL_HEADER]: id, ...headers } = request.headers
    try {
      const response = await inner({ ...request, headers })
      if (id !== undefined) {
        outcomes.set(id, {
          total: count(response.header("x-wp-total")),
          totalPages: count(response.header("x-wp-totalpages")),
          refusal: null,
        })
      }
      return response
    } catch (error) {
      if (id !== undefined && error instanceof TransportRefusal) {
        outcomes.set(id, { total: null, totalPages: null, refusal: reasonOf(error) })
      }
      throw error
    }
  }

  return {
    transport,
    /** A fresh id for one call's header. */
    tag: (): string => randomBytes(8).toString("hex"),
    /** The call's outcome, forgotten once taken. */
    take: (id: string): Observed | undefined => {
      const outcome = outcomes.get(id)
      outcomes.delete(id)
      return outcome
    },
  }
}
