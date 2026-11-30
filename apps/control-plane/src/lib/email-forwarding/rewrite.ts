import { mailbox } from "../email-relay/mailbox"

/**
 * A received message made fit to forward (docs/27 §6.1, M6). Forwarding
 * as received breaks SPF and, for a `p=reject` sender, DMARC: Gmail drops
 * it. So the message goes on as the shop's own: From
 * `"<sender> via <shop>" <yonlendirme@<shop domain>>` (DKIM-signed by the
 * shop's domain at SES), Reply-To the original sender (or its own
 * Reply-To), and every header that speaks for the old route goes: the
 * sender's DKIM and ARC signatures (they would fail on the new From),
 * Return-Path, Sender, authentication results, SES's own receipt headers,
 * Message-ID (SES gives its own) and Bcc. The body's bytes are untouched.
 * `X-QT-Forwarded` marks our forward: a marked message is never forwarded
 * again (a loop through a target on another forwarding shop).
 */

export const FORWARD_MARKER = "X-QT-Forwarded"
/** More hops than this is a loop somewhere (RFC 5321 §6.3 suggests 100; real mail has < 20). */
export const MAX_RECEIVED_HOPS = 30

const DROPPED = new Set([
  "from",
  "sender",
  "reply-to",
  "return-path",
  "dkim-signature",
  "domainkey-signature",
  "arc-seal",
  "arc-message-signature",
  "arc-authentication-results",
  "authentication-results",
  "received-spf",
  "message-id",
  "bcc",
  "delivered-to",
  "x-original-to",
  "errors-to",
  "x-forwarded-to",
  "x-forwarded-for",
])

export interface HeaderField {
  /** As written, lower-cased for matching. */
  name: string
  /** The field's bytes as received (latin1), continuation lines included, no final line break. */
  raw: string
}

export interface ParsedMessage {
  fields: HeaderField[]
  /** The line break the message uses. */
  eol: "\r\n" | "\n"
  body: Buffer
}

/** RFC 5322 §3.6.8: printable ASCII but the colon, no space. */
const FIELD_NAME = /^[!-9;-~]+$/

/**
 * Splits a message into its header fields and body; null when there is no
 * header block, or it is malformed: a line that is neither a field nor its
 * fold, a field name off RFC 5322's set, a lone CR or LF inside a field.
 */
export function parseMessage(raw: Buffer): ParsedMessage | null {
  const crlf = raw.indexOf("\r\n\r\n")
  const lf = raw.indexOf("\n\n")
  const useCrlf = crlf !== -1 && (lf === -1 || crlf < lf)
  const end = useCrlf ? crlf : lf
  if (end <= 0) {
    return null
  }
  const eol = useCrlf ? "\r\n" : "\n"
  const head = raw.subarray(0, end).toString("latin1")
  const body = raw.subarray(end + eol.length * 2)
  const fields: HeaderField[] = []
  for (const line of head.split(eol)) {
    // A lone CR or LF inside a field would start a header of its own downstream (review O4)
    if (/[\r\n]/.test(line)) {
      return null
    }
    const last = fields.at(-1)
    if (last && /^[ \t]/.test(line)) {
      last.raw += `${eol}${line}`
      continue
    }
    const colon = line.indexOf(":")
    const name = line.slice(0, colon)
    if (colon < 1 || !FIELD_NAME.test(name)) {
      return null
    }
    fields.push({ name: name.toLowerCase(), raw: line })
  }
  return { fields, eol, body }
}

/** A field's value on one line (unfolded), its bytes read as UTF-8. */
export function fieldValue(field: HeaderField): string {
  const value = field.raw.slice(field.raw.indexOf(":") + 1)
  return Buffer.from(value.replace(/\r?\n[ \t]/g, " "), "latin1")
    .toString("utf8")
    .trim()
}

const first = (message: ParsedMessage, name: string): string | null => {
  const field = message.fields.find((candidate) => candidate.name === name)
  return field ? fieldValue(field) : null
}

const ENCODED_WORD = /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g

/** RFC 2047 encoded words in a display name, decoded (UTF-8 and Latin-1; any other left as is). */
export function decodeWords(text: string): string {
  return text
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(ENCODED_WORD, (whole, charset: string, kind: string, data: string) => {
      const label = charset.toLowerCase().split("*")[0] ?? ""
      if (!["utf-8", "iso-8859-1", "iso-8859-9", "us-ascii", "windows-1254"].includes(label)) {
        return whole
      }
      const bytes =
        kind.toLowerCase() === "b"
          ? Buffer.from(data, "base64")
          : Buffer.from(
              data
                .replace(/_/g, " ")
                .replace(/=([0-9A-Fa-f]{2})/g, (_m, hex: string) =>
                  String.fromCharCode(parseInt(hex, 16))
                ),
              "latin1"
            )
      try {
        return new TextDecoder(label).decode(bytes)
      } catch {
        return whole
      }
    })
}

const ADDRESS =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/

/** The first mailbox of an address header: its display name and address, or null. */
export function parseMailbox(value: string | null): { name: string; email: string } | null {
  if (value === null) {
    return null
  }
  const angled = /^(.*?)<([^<>\s]+)>/.exec(value)
  const email = (angled ? angled[2] : value.split(",")[0])?.trim() ?? ""
  if (!ADDRESS.test(email)) {
    return null
  }
  const name = decodeWords(
    (angled?.[1] ?? "")
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/\\(.)/g, "$1")
  )
  return { name, email: email.toLowerCase() }
}

/** The original sender as the received message says it (From). */
export const originalSender = (message: ParsedMessage) => parseMailbox(first(message, "from"))

/**
 * The domain of a message's (single) From, lower-cased; null when it has
 * none, or more than one From (review D-1: a forward is sent only when its
 * rewritten From is on the shop's own domain).
 */
export function fromDomainOf(raw: Buffer): string | null {
  const parsed = parseMessage(raw)
  if (parsed?.fields.filter((field) => field.name === "from").length !== 1) {
    return null
  }
  const email = originalSender(parsed)?.email
  const at = email?.lastIndexOf("@") ?? -1
  return email && at > 0 ? email.slice(at + 1).toLowerCase() : null
}

/** Whether this message is one of our own forwards, or has gone round too many hops. */
export function isLooping(message: ParsedMessage): boolean {
  const marker = FORWARD_MARKER.toLowerCase()
  return (
    message.fields.some((field) => field.name === marker) ||
    message.fields.filter((field) => field.name === "received").length > MAX_RECEIVED_HOPS
  )
}

export interface RewriteInput {
  /** `yonlendirme@<shop domain>`. */
  fromAddress: string
  shopName: string
}

/** The longest a sender's name is shown: ` via <shop>` always fits after it (review D2). */
export const SHOWN_SENDER_MAX = 60

/** The sender as shown before ` via <shop>`: no control or format character (bidi, zero-width), clipped. */
export function shownSender(sender: { name: string; email: string }): string {
  const clean = (text: string) =>
    text
      .replace(/[\p{Cf}]+/gu, "")
      .replace(/[\p{Cc}\u2028\u2029\s]+/gu, " ")
      .trim()
  const name = clean(sender.name)
  const shown = name === "" ? clean(sender.email) : name
  const chars = Array.from(shown)
  return chars.length > SHOWN_SENDER_MAX
    ? `${chars.slice(0, SHOWN_SENDER_MAX - 1).join("")}…`
    : shown
}

/**
 * The message to send on, or null when it has no usable sender (no From we
 * can quote: nothing to reply to, nothing to forward).
 */
export function rewriteForForward(message: ParsedMessage, input: RewriteInput): Buffer | null {
  const sender = originalSender(message)
  if (!sender) {
    return null
  }
  const replyTo = parseMailbox(first(message, "reply-to")) ?? sender
  const from = mailbox({
    email: input.fromAddress,
    name: `${shownSender(sender)} via ${input.shopName}`,
  })
  const kept = message.fields.filter(
    (field) =>
      !DROPPED.has(field.name) &&
      !field.name.startsWith("x-ses-") &&
      field.name !== FORWARD_MARKER.toLowerCase()
  )
  const eol = message.eol
  const head = [
    `From: ${from}`,
    `Reply-To: ${replyTo.email}`,
    `${FORWARD_MARKER}: 1`,
    ...kept.map((field) => field.raw),
  ].join(eol)
  return Buffer.concat([Buffer.from(`${head}${eol}${eol}`, "latin1"), message.body])
}
