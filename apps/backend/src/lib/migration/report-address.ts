/**
 * An old-site address as the migration report shows it: without a
 * `user:pass@`, a query or a fragment, any of which may carry a password
 * or a signed token the old site put in its picture's link. Only for the
 * report's rows: the keys a run remembers keep the whole address, so a
 * later run still finds what it stored (and two pictures told apart only
 * by their query stay two).
 */
export function reportedAddress(address: string): string {
  if (!URL.canParse(address)) {
    // Not a URL: cut at the first `?` or `#` all the same
    return address.split(/[?#]/)[0] ?? ""
  }
  const url = new URL(address)
  url.username = ""
  url.password = ""
  url.search = ""
  url.hash = ""
  return url.toString()
}
