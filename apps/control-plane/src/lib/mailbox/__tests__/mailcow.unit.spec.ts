import { MAILCOW_ANSWER_MAX_BYTES, MAILCOW_TIMEOUT_MS, createMailcowProvider } from "../mailcow"
import type { Fetch } from "../mailcow"
import { providerCodeOf } from "../provider"
import { MAILBOX_ENV } from "../env"
import { mailcowStandIn } from "./mailcow-stand-in"

/** The Mailcow provider's own edges, after the M7 security review (O1, D1, D4, D5). */

// Not a secret: the stand-in API takes any key
const TEST_KEY = "k".repeat(24)
const DOMAIN = "magaza.example"
const LIMITS = { quotaMb: 5120, sendsPerHour: 100 }

const codeOf = async (run: Promise<unknown>) => {
  try {
    await run
  } catch (error) {
    return providerCodeOf(error)
  }
  return null
}

const withFetch = (fetch: Fetch) =>
  createMailcowProvider({ url: "https://mail.posta.example", apiKey: TEST_KEY, fetch })

const answering = (body: unknown): Fetch => {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
}

describe("the Mailcow provider after the security review (docs/27 M7)", () => {
  it("D1: takes `access_denied` as a refusal, so a remove it answers is not done", async () => {
    const provider = withFetch(answering([{ type: "danger", msg: ["access_denied"] }]))
    expect(await codeOf(provider.deleteMailbox(`a@${DOMAIN}`))).toBe("rejected")
    expect(await codeOf(provider.removeDomain(DOMAIN))).toBe("rejected")
    // A mailbox it does not know is still "not found", so a remove is done
    const gone = withFetch(answering([{ type: "danger", msg: ["mailbox_invalid"] }]))
    await expect(gone.deleteMailbox(`a@${DOMAIN}`)).resolves.toBeUndefined()
  })

  it("D4: holds each call to ten seconds", async () => {
    expect(MAILCOW_TIMEOUT_MS).toBe(10_000)
    let signal: AbortSignal | null | undefined
    const provider = withFetch(async (_url, init) => {
      signal = init.signal
      return Promise.resolve(new Response("[]", { status: 200 }))
    })
    await provider.listMailboxes(DOMAIN)
    expect(signal).toBeInstanceOf(AbortSignal)
  })

  it("D5: reads at most 256 KB of an answer", async () => {
    const big = JSON.stringify([
      { username: `a@${DOMAIN}`, pad: "x".repeat(MAILCOW_ANSWER_MAX_BYTES) },
    ])
    const provider = withFetch(() => Promise.resolve(new Response(big, { status: 200 })))
    expect(await codeOf(provider.listMailboxes(DOMAIN))).toBe("rejected")
    const small = withFetch(answering([{ username: `A@${DOMAIN}` }]))
    expect(await small.listMailboxes(DOMAIN)).toEqual([`a@${DOMAIN}`])
  })

  it("O1: lists only the domain's mailboxes, though Mailcow answers all for a domain it lacks", async () => {
    const standIn = mailcowStandIn()
    const provider = withFetch(standIn.fetch)
    await provider.addDomain({ domain: "baska.example", maxMailboxes: 100, ...LIMITS })
    await provider.createMailbox({
      localPart: "ali",
      domain: "baska.example",
      name: "",
      password: "Gizli-Parola-2026",
      ...LIMITS,
    })
    expect(await provider.listMailboxes(DOMAIN)).toEqual([])
    expect(await provider.listMailboxes("baska.example")).toEqual(["ali@baska.example"])
    // A look-alike or a second `@` is never taken for the domain's
    const tricky = withFetch(
      answering([
        { username: `x@evil${DOMAIN}` },
        { username: `x@${DOMAIN}@other.example` },
        { username: `ok@${DOMAIN}` },
        { username: 42 },
      ])
    )
    expect(await tricky.listMailboxes(DOMAIN)).toEqual([`ok@${DOMAIN}`])
    expect(await withFetch(answering({})).listMailboxes(DOMAIN)).toEqual([])
  })

  it("takes the web mail's address over https only (the panel opens it)", () => {
    const webmail = MAILBOX_ENV.MAILCOW_WEBMAIL_URL
    expect(webmail.safeParse("https://posta.example/SOGo/").success).toBe(true)
    expect(webmail.safeParse("http://posta.example/SOGo/").success).toBe(false)
    expect(webmail.safeParse("javascript:alert(1)").success).toBe(false)
  })
})
