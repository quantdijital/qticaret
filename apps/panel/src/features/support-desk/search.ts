/** A support request's id as the control plane makes it; nothing else is put in an address. */
export const SUPPORT_ID = /^[A-Za-z0-9_]{1,64}$/

/** `?request=<id>`: the old link to a request (now its own page); an id only, else left out. */
export const supportSearch = (search: Record<string, unknown>): { request?: string } => {
  const value = search["request"]
  return typeof value === "string" && SUPPORT_ID.test(value) ? { request: value } : {}
}
