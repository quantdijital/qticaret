import { CLICK_PATH } from "../../src/lib/email-metrics/token"
import type { HttpClient, RequestConfig } from "./http"
import { settle } from "./http"

/**
 * A measured marketing e-mail's links (docs/27 M5) go through the click
 * redirect, so a test reads where a link leads the way the recipient's
 * client does: it follows the redirect and takes its 302 `location`. The
 * redirect itself only answers; it never calls the target (a one-time link
 * stays unspent).
 */

const NO_FOLLOW = { responseType: "text", maxRedirects: 0 } as RequestConfig

/** The click redirect's links in an e-mail's HTML, as paths the test server takes. */
export function trackedLinks(html: string): string[] {
  const paths: string[] = []
  for (const [, raw] of html.matchAll(/\shref="([^"]*)"/g)) {
    let url: URL
    try {
      url = new URL((raw ?? "").replaceAll("&amp;", "&"))
    } catch {
      continue
    }
    if (url.pathname === CLICK_PATH) {
      paths.push(`${url.pathname}${url.search}`)
    }
  }
  return paths
}

/** Where each of the e-mail's tracked links leads; throws on anything but a redirect. */
export async function trackedTargets(http: HttpClient, html: string): Promise<string[]> {
  const targets: string[] = []
  for (const path of trackedLinks(html)) {
    const response = await settle(http.get(path, NO_FOLLOW))
    const location = response.headers["location"]
    if (response.status !== 302 || typeof location !== "string") {
      throw new Error(`tracked link did not redirect: ${String(response.status)}`)
    }
    targets.push(location)
  }
  return targets
}
