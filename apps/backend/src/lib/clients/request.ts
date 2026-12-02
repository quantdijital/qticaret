import { randomBytes } from "node:crypto"
import { isSafeFetchError } from "../security"

/**
 * A request the client refuses to send because of how it was built (a
 * programming error): never retried, never counted against the provider.
 * Messages name the problem and at most a header name, never a value.
 */
export class HttpClientMisuse extends Error {
  override readonly name = "HttpClientMisuse"
}

export type RequestPath = string | readonly string[]
export type QueryValues = Readonly<Record<string, string | number | boolean | undefined>>

// Characters that change what a raw path means: a query, a fragment, a
// backslash, control characters, and dot segments, encoded or not
const UNSAFE_PATH = /[?#\\\p{Cc}]|(?:^|\/)(?:\.|%2e){1,2}(?=\/|$)/iu

/**
 * The URL under `base`: its path prefix is kept (`/api/v1` + `/shipments`)
 * and the result must stay below it. Segments given as an array are
 * encoded one by one, so input such as a tracking number cannot add
 * segments, a query or a fragment.
 */
export function buildUrl(base: URL, path: RequestPath, query: QueryValues = {}): URL {
  const basePath = base.pathname.replace(/\/+$/, "")
  let suffix: string
  if (typeof path === "string") {
    if (!path.startsWith("/") || UNSAFE_PATH.test(path)) {
      throw new HttpClientMisuse("http client: unsafe path")
    }
    suffix = path
  } else {
    if (path.length === 0 || path.some((segment) => ["", ".", ".."].includes(segment))) {
      throw new HttpClientMisuse("http client: unsafe path segment")
    }
    suffix = `/${path.map(encodeURIComponent).join("/")}`
  }
  const url = new URL(base.origin)
  url.pathname = `${basePath}${suffix}`
  if (!url.pathname.startsWith(`${basePath}/`)) {
    throw new HttpClientMisuse("http client: path leaves the base URL")
  }
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      url.searchParams.set(name, String(value))
    }
  }
  return url
}

/** Merges header sets by lowercase name (later wins) and checks every value. */
export function mergeHeaders(
  ...sets: readonly (Readonly<Record<string, string>> | undefined)[]
): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const set of sets) {
    for (const [name, value] of Object.entries(set ?? {})) {
      const lower = name.toLowerCase()
      try {
        new Headers([[lower, value]])
      } catch {
        // fetch's own error quotes the value, which may be a key
        throw new HttpClientMisuse(`http client: invalid value for header ${lower}`)
      }
      merged[lower] = value
    }
  }
  return merged
}

export type FormValues = Readonly<Record<string, string>>

/** A `multipart/form-data` body: text fields, then one file. */
export interface MultipartBody {
  fields: FormValues
  file: { field: string; filename: string; contentType: string; bytes: Uint8Array }
}

// A field's name or value, or the file's name, must not end its part early
const PART_SAFE = /^[^\r\n"]*$/

/**
 * The body's bytes and its content type, under a random boundary. Names
 * and values that could break a part (a line end, a quote) are refused.
 */
export function multipartOf(body: MultipartBody): {
  contentType: string
  bytes: Uint8Array<ArrayBuffer>
} {
  const boundary = `----qt${randomBytes(12).toString("hex")}`
  const texts = [...Object.entries(body.fields), [body.file.field, body.file.filename]]
  if (
    texts.some(([name, value]) => !PART_SAFE.test(name ?? "") || !PART_SAFE.test(value ?? "")) ||
    !PART_SAFE.test(body.file.contentType)
  ) {
    throw new HttpClientMisuse("http client: a multipart field cannot carry a line end or quote")
  }
  const parts: Buffer[] = Object.entries(body.fields).map(([name, value]) =>
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      "utf8"
    )
  )
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${body.file.field}"; filename="${body.file.filename}"\r\nContent-Type: ${body.file.contentType}\r\n\r\n`,
      "utf8"
    ),
    Buffer.from(body.file.bytes),
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")
  )
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    bytes: new Uint8Array(Buffer.concat(parts)),
  }
}

/** The content type of the body `serializeBody` builds from the same arguments. */
export function contentTypeHeader(
  json: unknown,
  form?: FormValues,
  xml?: string,
  xmlType?: string
): Record<string, string> | undefined {
  if (xml !== undefined) {
    return { "content-type": xmlType ?? "text/xml; charset=utf-8" }
  }
  if (form !== undefined) {
    return { "content-type": "application/x-www-form-urlencoded" }
  }
  return json === undefined ? undefined : { "content-type": "application/json" }
}

/**
 * The request body: JSON, form fields encoded as
 * `application/x-www-form-urlencoded` (PayTR's APIs take forms), or an
 * XML document as written (SOAP carriers, adr/0035). One of them, never
 * two.
 */
export function serializeBody(
  method: string,
  json: unknown,
  form?: FormValues,
  xml?: string
): string | undefined {
  if (json === undefined && form === undefined && xml === undefined) {
    return undefined
  }
  if (method === "GET" || method === "HEAD") {
    throw new HttpClientMisuse(`http client: ${method} cannot carry a body`)
  }
  if (xml !== undefined) {
    if (json !== undefined || form !== undefined) {
      throw new HttpClientMisuse("http client: a request has one body, not two")
    }
    return xml
  }
  if (form !== undefined) {
    if (json !== undefined) {
      throw new HttpClientMisuse("http client: a request has a JSON or a form body, not both")
    }
    return new URLSearchParams(Object.entries(form)).toString()
  }
  let body: unknown
  try {
    body = JSON.stringify(json)
  } catch {
    throw new HttpClientMisuse("http client: the JSON body cannot be serialized")
  }
  // undefined at run time for a function or a symbol, whatever the lib types say
  if (typeof body !== "string") {
    throw new HttpClientMisuse("http client: the JSON body cannot be serialized")
  }
  return body
}

// Failures that happen before a byte of the request leaves: safe to send again
const NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
])

const codeOf = (value: unknown): string | undefined => {
  const code = (value as { code?: unknown } | null)?.code
  return typeof code === "string" ? code : undefined
}

/**
 * The error's own code or its cause's: undici wraps network errors in
 * `TypeError: fetch failed` with the system error as `cause`.
 */
export function networkErrorCode(error: unknown): string | undefined {
  return codeOf(error) ?? codeOf((error as { cause?: unknown } | null)?.cause)
}

/** True when the request certainly never reached the provider. */
export function wasNotSent(error: unknown): boolean {
  if (isSafeFetchError(error)) {
    return error.reason === "dns_failed"
  }
  const code = networkErrorCode(error)
  return code !== undefined && NOT_SENT_CODES.has(code)
}

/** What a log line says about a network error: names and codes, no message. */
export function describeNetworkError(error: unknown): Record<string, string | undefined> {
  const name = (error as { name?: unknown } | null)?.name
  return {
    name: typeof name === "string" ? name : undefined,
    code: networkErrorCode(error),
  }
}

/** Validates a numeric option: NaN or Infinity would silently lift a limit. */
export function integerOption(
  name: string,
  value: number | undefined,
  fallback: number,
  min: number
): number {
  const chosen = value ?? fallback
  if (!Number.isSafeInteger(chosen) || chosen < min) {
    throw new RangeError(`http client: ${name} must be an integer of at least ${String(min)}`)
  }
  return chosen
}

/** The JSON body, `undefined` for an empty one, or `invalid` when it is not JSON. */
export function parseJsonBody(text: string): { value: unknown } | "invalid" {
  if (text === "") {
    return { value: undefined }
  }
  try {
    return { value: JSON.parse(text) as unknown }
  } catch {
    return "invalid"
  }
}
