/**
 * A reset e-mail's link (D8): `/hesap/sifre-yenile#token=…&email=…`. The
 * key rides after `#`, as a staff reset link's does: a fragment never
 * reaches an access log, a proxy or a Referer. Links mailed before that
 * carried it in the query (`?token=…&email=…`); those are still read for
 * their quarter of an hour, then taken out of the address all the same.
 */

/** Medusa's reset token: a JWT. */
const TOKEN = /^[\w-]+\.[\w-]+\.[\w-]+$/
const EMAIL_MAX = 254

export interface ResetLink {
  token: string
  email: string | null
}

/** The link's key and address from its parameters, or null without a well-formed key. */
export function resetLinkOf(params: URLSearchParams): ResetLink | null {
  const token = params.get("token")
  if (token === null || !TOKEN.test(token)) {
    return null
  }
  const email = params.get("email")
  return { token, email: email ? email.slice(0, EMAIL_MAX) : null }
}

export interface ResetLinkInAddress {
  /** The key the address carried: the fragment's first, the old query's otherwise. */
  link: ResetLink | null
  /** Where it came from: an old link's query is already read by the page. */
  from: "fragment" | "query" | null
  /** The address to show instead, without the key; null when there is nothing to take out. */
  clean: string | null
}

/** What a reset page's address carries, and the address without it. */
export function resetLinkIn(href: string): ResetLinkInAddress {
  const url = URL.parse(href)
  if (!url) {
    return { link: null, from: null, clean: null }
  }
  const fragment = resetLinkOf(new URLSearchParams(url.hash.replace(/^#/, "")))
  const query = fragment ? null : resetLinkOf(url.searchParams)
  const carries = url.hash !== "" || url.searchParams.has("token") || url.searchParams.has("email")
  return {
    link: fragment ?? query,
    from: fragment ? "fragment" : query ? "query" : null,
    clean: carries ? url.pathname : null,
  }
}

/** The link as the page keeps it for a moment in its own cookie. */
export const encodeResetLink = (link: ResetLink): string =>
  new URLSearchParams(
    link.email ? { token: link.token, email: link.email } : { token: link.token }
  ).toString()

export const decodeResetLink = (value: string | undefined): ResetLink | null =>
  value ? resetLinkOf(new URLSearchParams(value)) : null
