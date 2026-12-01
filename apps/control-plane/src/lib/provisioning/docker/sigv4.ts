import { createHash, createHmac } from "node:crypto"

/**
 * AWS Signature Version 4 for the object store's admin calls (object-store.ts):
 * the embedded IAM API (service `iam`) and bucket calls (service `s3`) on
 * SeaweedFS. The control plane has no AWS IAM client and adds no package for
 * a handful of form posts; this is the documented algorithm, nothing more.
 * Only plain paths are signed here (`/` and `/<bucket>`): no segment needs
 * encoding, so S3's single and IAM's double URI encoding agree.
 */

export interface SigV4Request {
  method: string
  url: URL
  /** Lower-case names; `host` and `x-amz-date` are added here. */
  headers: Record<string, string>
  body: string
  service: "iam" | "s3"
  region: string
  accessKeyId: string
  secretAccessKey: string
  now: Date
}

const sha256Hex = (data: string): string => createHash("sha256").update(data).digest("hex")
const hmac = (key: Buffer | string, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest()

// RFC 3986 unreserved characters stay; everything else percent-encoded
const encode = (value: string): string =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  )

function canonicalQuery(url: URL): string {
  return [...url.searchParams.entries()]
    .map(([key, value]) => [encode(key), encode(value)] as const)
    .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : 1) : a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`)
    .join("&")
}

/** `20150830T123600Z` and `20150830`. */
export function amzDates(now: Date): { stamp: string; day: string } {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "")
  return { stamp, day: stamp.slice(0, 8) }
}

/** The key that signs one day's requests to one service in one region. */
export function signingKey(secret: string, day: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), service), "aws4_request")
}

/** The request's headers with `host`, `x-amz-date` and `authorization` added. */
export function signRequest(req: SigV4Request): Record<string, string> {
  const { stamp, day } = amzDates(req.now)
  const headers: Record<string, string> = {
    ...req.headers,
    host: req.url.host,
    "x-amz-date": stamp,
  }
  const names = Object.keys(headers)
    .map((name) => name.toLowerCase())
    .sort()
  const canonicalHeaders = names
    .map((name) => `${name}:${(headers[name] ?? "").trim().replace(/\s+/g, " ")}\n`)
    .join("")
  const signedHeaders = names.join(";")
  const canonical = [
    req.method,
    req.url.pathname || "/",
    canonicalQuery(req.url),
    canonicalHeaders,
    signedHeaders,
    sha256Hex(req.body),
  ].join("\n")
  const scope = `${day}/${req.region}/${req.service}/aws4_request`
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonical)].join("\n")
  const signature = hmac(
    signingKey(req.secretAccessKey, day, req.region, req.service),
    toSign
  ).toString("hex")
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${req.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }
}

export { sha256Hex }
