/** `?request=<id>`: the request whose thread is open (the bell's link); an id only, else left out. */
export const supportSearch = (search: Record<string, unknown>): { request?: string } => {
  const value = search["request"]
  return typeof value === "string" && /^[A-Za-z0-9_]{1,64}$/.test(value) ? { request: value } : {}
}
