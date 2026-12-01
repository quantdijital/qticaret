import { isSafeHref } from "../content"

/**
 * The address mail clients get: https, or a path on the shop (made
 * absolute with the utm at send time). No `{belirteç}` in it: the
 * recipient's name (`{ad}`) would go to whoever the link leads to.
 */
export const isEmailHref = (href: string): boolean =>
  isSafeHref(href) && !/[{}]/.test(href) && (href.startsWith("/") || /^https:\/\//i.test(href))

/** A picture's address: https only, and no `{belirteç}`. */
export const isEmailImage = (src: string): boolean =>
  isSafeHref(src) && !/[{}]/.test(src) && /^https:\/\//i.test(src)
