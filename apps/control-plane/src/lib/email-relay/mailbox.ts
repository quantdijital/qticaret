// Control characters and the two Unicode line separators: a header stays on one line
const LINE_BREAKING = new RegExp("[\\p{Cc}\\u2028\\u2029]+", "gu")
const PRINTABLE_ASCII = new RegExp("^[\\x20-\\x7e]*$")

/**
 * A From header as SES takes it: the display name on one line, quoted and
 * escaped (the shop's backend does the same, `lib/messaging/email/transports.ts`).
 * A name that is not plain ASCII is sent as an RFC 2047 encoded word.
 */
export function mailbox(address: { email: string; name: string }): string {
  const name = address.name.replace(LINE_BREAKING, " ").trim().slice(0, 100)
  if (name === "") {
    return address.email
  }
  if (PRINTABLE_ASCII.test(name)) {
    return `"${name.replace(/[\\"]/g, (char) => `\\${char}`)}" <${address.email}>`
  }
  return `=?UTF-8?B?${Buffer.from(name, "utf8").toString("base64")}?= <${address.email}>`
}
