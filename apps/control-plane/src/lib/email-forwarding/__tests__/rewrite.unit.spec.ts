import { mailbox } from "../../email-relay/mailbox"
import {
  FORWARD_MARKER,
  decodeWords,
  fromDomainOf,
  isLooping,
  parseMailbox,
  parseMessage,
  rewriteForForward,
  shownSender,
  SHOWN_SENDER_MAX,
} from "../rewrite"

const BODY = "Merhaba,\r\nsiparişim nerede?\r\n"

function received(headers: string[], body = BODY): Buffer {
  return Buffer.concat([
    Buffer.from(`${headers.join("\r\n")}\r\n\r\n`, "utf8"),
    Buffer.from(body, "utf8"),
  ])
}

const ORIGINAL = [
  "Return-Path: <bounce@sender.example>",
  "Received: from mail.sender.example by inbound-smtp.eu-central-1.amazonaws.com",
  "DKIM-Signature: v=1; a=rsa-sha256; d=sender.example; s=s1;",
  "\tbh=abc; b=def",
  "ARC-Seal: i=1; a=rsa-sha256; cv=none",
  "Authentication-Results: amazonses.com; spf=pass",
  "Received-SPF: pass",
  "X-SES-Spam-Verdict: PASS",
  "X-SES-Receipt: AEFBQUFB",
  'From: "Ayşe Yılmaz" <ayse@sender.example>',
  "Sender: list@sender.example",
  "To: info@shop.example",
  "Cc: other@sender.example",
  "Bcc: hidden@sender.example",
  "Subject: =?UTF-8?B?U2lwYXJpxZ8gc29ydXN1?=",
  "Message-ID: <abc@sender.example>",
  "Date: Mon, 30 Nov 2026 10:00:00 +0000",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=utf-8",
]

const INPUT = { fromAddress: "yonlendirme@shop.example", shopName: "Bıçak Atölyesi" }

function forward(raw: Buffer): Buffer {
  const out = rewriteForForward(parseMessage(raw) as never, INPUT)
  if (!out) {
    throw new Error("not forwarded")
  }
  return out
}

function headerNames(raw: Buffer): string[] {
  const parsed = parseMessage(raw)
  return (parsed?.fields ?? []).map((field) => field.name)
}

describe("rewriteForForward", () => {
  it("sends as the shop with the original sender in Reply-To and the body untouched", () => {
    const out = forward(received(ORIGINAL))
    const text = out.toString("utf8")
    const fromLine = text.split("\r\n")[0] ?? ""
    expect(fromLine).toMatch(/^From: =\?UTF-8\?B\?.+\?= <yonlendirme@shop\.example>$/)
    const encoded = /=\?UTF-8\?B\?(.+)\?=/.exec(fromLine)?.[1] ?? ""
    expect(Buffer.from(encoded, "base64").toString("utf8")).toBe("Ayşe Yılmaz via Bıçak Atölyesi")
    expect(text).toContain("\r\nReply-To: ayse@sender.example\r\n")
    expect(text).toContain(`\r\n${FORWARD_MARKER}: 1\r\n`)
    expect(text.endsWith(`\r\n\r\n${BODY}`)).toBe(true)
  })

  it("drops the old route's headers and keeps the message's own", () => {
    const names = headerNames(forward(received(ORIGINAL)))
    for (const gone of [
      "return-path",
      "dkim-signature",
      "arc-seal",
      "authentication-results",
      "received-spf",
      "x-ses-spam-verdict",
      "x-ses-receipt",
      "sender",
      "bcc",
      "message-id",
    ]) {
      expect(names).not.toContain(gone)
    }
    expect(names.filter((name) => name === "from")).toHaveLength(1)
    for (const kept of [
      "to",
      "cc",
      "subject",
      "date",
      "mime-version",
      "content-type",
      "received",
    ]) {
      expect(names).toContain(kept)
    }
  })

  it("keeps the folded DKIM signature's continuation out too", () => {
    const text = forward(received(ORIGINAL)).toString("utf8")
    expect(text).not.toContain("bh=abc")
  })

  it("answers to the message's own Reply-To when it has one", () => {
    const raw = received([...ORIGINAL, "Reply-To: Destek <destek@sender.example>"])
    const text = forward(raw).toString("utf8")
    expect(text).toContain("\r\nReply-To: destek@sender.example\r\n")
    expect(text.match(/^Reply-To:/gim)).toHaveLength(1)
  })

  it("uses the address when the sender has no name, and keeps LF-only messages LF", () => {
    const raw = Buffer.from("From: bob@sender.example\nSubject: hi\n\nbody\n", "utf8")
    const text = forward(raw).toString("utf8")
    expect(text.split("\n")[0]).toBe(
      "From: =?UTF-8?B?" +
        Buffer.from("bob@sender.example via Bıçak Atölyesi").toString("base64") +
        "?= <yonlendirme@shop.example>"
    )
    expect(text).not.toContain("\r")
    expect(text.endsWith("\n\nbody\n")).toBe(true)
  })

  it("cannot be made to add a header through the sender's name", () => {
    const raw = received([
      `From: =?UTF-8?B?${Buffer.from("Evil\r\nBcc: victim@x.example").toString("base64")}?= <evil@sender.example>`,
      "Subject: x",
    ])
    const text = forward(raw).toString("utf8")
    expect(text).not.toMatch(/^Bcc:/im)
  })

  it("refuses a message without a usable sender", () => {
    expect(rewriteForForward(parseMessage(received(["Subject: x"])) as never, INPUT)).toBeNull()
    expect(
      rewriteForForward(
        parseMessage(received(["From: not an address", "Subject: x"])) as never,
        INPUT
      )
    ).toBeNull()
  })
})

describe("parseMessage", () => {
  it("refuses bytes without a header block", () => {
    expect(parseMessage(Buffer.from("no headers here"))).toBeNull()
    expect(parseMessage(Buffer.from("\r\n\r\nbody"))).toBeNull()
  })

  it.each([
    [
      "a lone LF inside a CRLF field",
      "From: a@sender.example\r\nSubject: x\nBcc: victim@x.example\r\n\r\nbody",
    ],
    [
      "a lone CR inside a CRLF field",
      "From: a@sender.example\r\nSubject: x\rBcc: victim@x.example\r\n\r\nbody",
    ],
    [
      "a CR inside an LF message's field",
      "From: a@sender.example\nSubject: x\rBcc: v@x.example\n\nbody",
    ],
    ["a field name with a space", "From: a@sender.example\r\nBad Name: x\r\n\r\nbody"],
    ["a field name with a control byte", "From: a@sender.example\r\nX\u0001: x\r\n\r\nbody"],
    ["a space before the colon", "From: a@sender.example\r\nSubject : x\r\n\r\nbody"],
  ])("refuses %s as malformed (review O4)", (_case, raw) => {
    expect(parseMessage(Buffer.from(raw, "latin1"))).toBeNull()
  })

  it("keeps a folded field whole", () => {
    const parsed = parseMessage(
      Buffer.from("From: a@sender.example\r\nSubject: one\r\n two\r\n\r\nbody")
    )
    expect(parsed?.fields.map((field) => field.name)).toEqual(["from", "subject"])
  })
})

describe("shownSender (review D2)", () => {
  it("clips a long name so ' via <shop>' always follows", () => {
    const long = "A".repeat(200)
    const text = forward(received([`From: "${long}" <a@sender.example>`, "Subject: x"])).toString(
      "utf8"
    )
    const fromLine = text.split("\r\n")[0] ?? ""
    expect(Array.from(shownSender({ name: long, email: "a@sender.example" }))).toHaveLength(
      SHOWN_SENDER_MAX
    )
    const decoded = /=\?UTF-8\?B\?([^?]+)\?=/.exec(fromLine)?.[1] ?? ""
    expect(Buffer.from(decoded, "base64").toString("utf8")).toMatch(/… via Bıçak Atölyesi$/)
  })

  it("drops format characters (bidi overrides, zero-width) from the name", () => {
    expect(shownSender({ name: "Ban\u202Eka\u200B\u2066 Destek", email: "a@x.example" })).toBe(
      "Banka Destek"
    )
    expect(shownSender({ name: "\u200B\u200D", email: "a@x.example" })).toBe("a@x.example")
    // The relay's own From too
    expect(mailbox({ email: "a@x.example", name: "Ban\u202Eka" })).toBe('"Banka" <a@x.example>')
  })
})

describe("fromDomainOf (PR #582 review D-1)", () => {
  it("reads the rewritten From's domain: the shop's, never the original sender's", () => {
    expect(fromDomainOf(forward(received(ORIGINAL)))).toBe("shop.example")
  })

  it("is null for no From, two From fields, or a From with no domain", () => {
    expect(fromDomainOf(received(["To: a@b.example", "Subject: x"]))).toBeNull()
    expect(
      fromDomainOf(received(["From: a@shop.example", "From: b@other.example", "Subject: x"]))
    ).toBeNull()
    expect(fromDomainOf(received(["From: nobody", "Subject: x"]))).toBeNull()
  })

  it("lower-cases the domain", () => {
    expect(fromDomainOf(received(["From: A <a@Shop.Example>", "Subject: x"]))).toBe("shop.example")
  })
})

describe("isLooping", () => {
  it("knows our own forward by its marker", () => {
    const raw = received([...ORIGINAL, `${FORWARD_MARKER}: 1`])
    expect(isLooping(parseMessage(raw) as never)).toBe(true)
    expect(isLooping(parseMessage(received(ORIGINAL)) as never)).toBe(false)
  })

  it("stops a message that went round too many hops", () => {
    const hops = Array.from({ length: 31 }, (_v, i) => `Received: from hop${String(i)}`)
    expect(isLooping(parseMessage(received([...hops, ...ORIGINAL])) as never)).toBe(true)
  })
})

describe("parseMailbox and decodeWords", () => {
  it("reads quoted, encoded and bare forms", () => {
    expect(parseMailbox('"Ali" <ALI@X.example>')).toEqual({ name: "Ali", email: "ali@x.example" })
    expect(parseMailbox("=?utf-8?Q?=C3=87a=C4=9Fr=C4=B1?= <c@x.example>")).toEqual({
      name: "Çağrı",
      email: "c@x.example",
    })
    expect(parseMailbox("c@x.example")).toEqual({ name: "", email: "c@x.example" })
    expect(parseMailbox("<not-an-address>")).toBeNull()
    expect(decodeWords("=?x-unknown?B?QQ==?=")).toBe("=?x-unknown?B?QQ==?=")
  })
})
