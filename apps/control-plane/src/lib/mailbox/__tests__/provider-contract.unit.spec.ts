import { createFakeMailboxProvider } from "../fake"
import { createMailcowProvider } from "../mailcow"
import type { Fetch } from "../mailcow"
import { MailboxProviderError, providerCodeOf } from "../provider"
import type { MailboxProvider } from "../provider"

/**
 * The provider contract (docs/27 M7, `provider.ts`), held against every
 * provider: the fake, and Mailcow over an in-memory stand-in of its API
 * (the shapes of mailcow-dockerized's openapi.yaml: writes answer 200
 * with messages, `danger` and a language key when they fail). Scenario B
 * (M8) joins this list.
 */

interface Box {
  quota: number
  rl: number | null
  active: number
  usedBytes: number
}

/** Mailcow's API as far as we call it, in memory; keeps what each call carried. */
function mailcowStandIn() {
  const domains = new Set<string>()
  const boxes = new Map<string, Box>()
  const aliases = new Map<string, string>()
  const calls: { path: string; key: string | null; body: string }[] = []
  const ok = [{ type: "success", msg: ["ok"] }]
  const fail = (key: string) => [{ type: "danger", msg: [key, "value"] }]
  const fetch: Fetch = async (url, init) => {
    await Promise.resolve()
    const path = new URL(url).pathname.replace(/^\/api\/v1\//, "")
    const headers = init.headers as Record<string, string>
    const body = typeof init.body === "string" ? init.body : ""
    calls.push({ path, key: headers["X-API-Key"] ?? null, body })
    const data = body ? (JSON.parse(body) as Record<string, unknown>) : {}
    const answer = (value: unknown) => new Response(JSON.stringify(value), { status: 200 })
    if (path === "add/domain") {
      const domain = String(data["domain"])
      if (domains.has(domain)) {
        return answer(fail("domain_exists"))
      }
      domains.add(domain)
      return answer(ok)
    }
    if (path === "delete/domain") {
      const [domain] = data as unknown as string[]
      if ([...boxes.keys()].some((address) => address.endsWith(`@${String(domain)}`))) {
        return answer(fail("domain_not_empty"))
      }
      return answer(domains.delete(String(domain)) ? ok : fail("domain_not_found"))
    }
    if (path === "add/mailbox") {
      const address = `${String(data["local_part"])}@${String(data["domain"])}`
      if (!domains.has(String(data["domain"]))) {
        return answer(fail("domain_not_found"))
      }
      if (String(data["password"]).length < 12) {
        return answer(fail("password_complexity"))
      }
      if (boxes.has(address) || aliases.has(address)) {
        return answer(fail("object_exists"))
      }
      boxes.set(address, { quota: Number(data["quota"]), rl: null, active: 1, usedBytes: 0 })
      return answer(ok)
    }
    if (path === "delete/mailbox") {
      const [address] = data as unknown as string[]
      return answer(boxes.delete(String(address)) ? ok : fail("access_denied"))
    }
    if (path === "edit/mailbox" || path === "edit/rl-mbox") {
      const [address] = data["items"] as string[]
      const box = boxes.get(String(address))
      if (!box) {
        return answer(fail("access_denied"))
      }
      const attr = data["attr"] as Record<string, unknown>
      if (path === "edit/rl-mbox") {
        box.rl = Number(attr["rl_value"])
      } else {
        box.quota = attr["quota"] === undefined ? box.quota : Number(attr["quota"])
        box.active = attr["active"] === undefined ? box.active : Number(attr["active"])
      }
      return answer(ok)
    }
    if (path === "add/alias") {
      const address = String(data["address"])
      if (boxes.has(address) || aliases.has(address)) {
        return answer(fail("is_alias_or_mailbox"))
      }
      aliases.set(address, String(data["goto"]))
      return answer(ok)
    }
    if (path === "delete/alias") {
      const [address] = data as unknown as string[]
      return answer(aliases.delete(String(address)) ? ok : fail("alias_invalid"))
    }
    if (path.startsWith("get/dkim/")) {
      return answer({ dkim_txt: "v=DKIM1;k=rsa;t=s;s=email;p=ABC", dkim_selector: "dkim" })
    }
    if (path.startsWith("get/mailbox/")) {
      const address = decodeURIComponent(path.slice("get/mailbox/".length))
      const box = boxes.get(address)
      return answer(box ? { username: address, quota_used: box.usedBytes } : {})
    }
    return new Response("not found", { status: 404 })
  }
  return { fetch, domains, boxes, aliases, calls }
}

// Not a secret: the stand-in API takes any key
const TEST_KEY = "k".repeat(24)
const PASSWORD = "Gizli-Parola-2026"
const DOMAIN = "magaza.example"
const LIMITS = { quotaMb: 5120, sendsPerHour: 100 }

const providers: [string, () => MailboxProvider][] = [
  ["fake", () => createFakeMailboxProvider()],
  [
    "mailcow",
    () =>
      createMailcowProvider({
        url: "https://mail.posta.example",
        apiKey: TEST_KEY,
        fetch: mailcowStandIn().fetch,
      }),
  ],
]

const codeOf = async (run: Promise<unknown>) => {
  try {
    await run
  } catch (error) {
    return providerCodeOf(error)
  }
  return null
}

describe.each(providers)("the mailbox provider contract: %s", (_name, make) => {
  let provider: MailboxProvider
  beforeEach(async () => {
    provider = make()
    await provider.addDomain({ domain: DOMAIN, maxMailboxes: 100, ...LIMITS })
  })

  const create = (localPart: string, password = PASSWORD) =>
    provider.createMailbox({ localPart, domain: DOMAIN, name: "Ayşe", password, ...LIMITS })

  it("takes a domain twice without an error", async () => {
    await expect(
      provider.addDomain({ domain: DOMAIN, maxMailboxes: 100, ...LIMITS })
    ).resolves.toBeUndefined()
  })

  it("makes a mailbox once; a second of the same address is `exists`", async () => {
    await create("ayse")
    expect(await codeOf(create("ayse"))).toBe("exists")
    const used = await provider.usage([`ayse@${DOMAIN}`, `yok@${DOMAIN}`])
    expect([...used.keys()]).toEqual([`ayse@${DOMAIN}`])
  })

  it("will not let a domain with a mailbox go; removes are done when nothing is there", async () => {
    await create("ayse")
    expect(await codeOf(provider.removeDomain(DOMAIN))).toBe("not_empty")
    await provider.deleteMailbox(`ayse@${DOMAIN}`)
    await expect(provider.deleteMailbox(`ayse@${DOMAIN}`)).resolves.toBeUndefined()
    await provider.removeDomain(DOMAIN)
    await expect(provider.removeDomain(DOMAIN)).resolves.toBeUndefined()
  })

  it("changes a password and stops logins; an unknown mailbox is `not_found`", async () => {
    await create("ayse")
    await provider.setPassword(`ayse@${DOMAIN}`, "Yeni-Parola-2027x")
    await provider.setActive(`ayse@${DOMAIN}`, false)
    expect(await codeOf(provider.setPassword(`yok@${DOMAIN}`, "Yeni-Parola-2027x"))).toBe(
      "not_found"
    )
  })

  it("keeps an alias apart from a mailbox", async () => {
    await create("ayse")
    await provider.addAlias(`info@${DOMAIN}`, `ayse@${DOMAIN}`)
    expect(await codeOf(provider.addAlias(`ayse@${DOMAIN}`, `ayse@${DOMAIN}`))).toBe("exists")
    await provider.removeAlias(`info@${DOMAIN}`)
    await expect(provider.removeAlias(`info@${DOMAIN}`)).resolves.toBeUndefined()
  })

  it("names its MX in the records it gives, with SPF that lets SES send", async () => {
    const records = await provider.dnsRecords(DOMAIN)
    const mx = records.find((record) => record.purpose === "mx")
    expect(mx?.value).toBe(`10 ${provider.mxHosts()[0] ?? ""}`)
    expect(records.find((record) => record.purpose === "spf")?.value).toContain(
      "include:amazonses.com"
    )
    expect(records.some((record) => record.purpose === "dkim")).toBe(true)
    expect(provider.webmailUrl()).toMatch(/^https:\/\//)
  })
})

describe("the Mailcow provider (docs/27 M7)", () => {
  const setup = () => {
    const standIn = mailcowStandIn()
    const provider = createMailcowProvider({
      url: "https://mail.posta.example/",
      apiKey: TEST_KEY,
      fetch: standIn.fetch,
    })
    return { standIn, provider }
  }

  it("sends the key in X-API-Key and sets each mailbox's hourly sending limit and size", async () => {
    const { standIn, provider } = setup()
    await provider.addDomain({ domain: DOMAIN, maxMailboxes: 100, ...LIMITS })
    await provider.createMailbox({
      localPart: "ayse",
      domain: DOMAIN,
      name: "Ayşe",
      password: PASSWORD,
      quotaMb: 5120,
      sendsPerHour: 100,
    })
    expect(standIn.calls.every((call) => call.key === TEST_KEY)).toBe(true)
    expect(standIn.boxes.get(`ayse@${DOMAIN}`)).toMatchObject({ quota: 5120, rl: 100 })
    const domainCall = JSON.parse(standIn.calls[0]?.body ?? "{}") as Record<string, unknown>
    expect(domainCall).toMatchObject({ rl_frame: "h", maxquota: 5120, backupmx: 0 })
    await provider.setLimits(`ayse@${DOMAIN}`, { quotaMb: 2048, sendsPerHour: 20 })
    expect(standIn.boxes.get(`ayse@${DOMAIN}`)).toMatchObject({ quota: 2048, rl: 20 })
    expect(provider.webmailUrl()).toBe("https://mail.posta.example/SOGo/")
    expect(provider.mxHosts()).toEqual(["mail.posta.example"])
  })

  it("takes a mailbox back when its sending limit cannot be set (no mailbox without it)", async () => {
    const standIn = mailcowStandIn()
    const fetch: Fetch = async (url, init) =>
      url.endsWith("/edit/rl-mbox")
        ? new Response(JSON.stringify([{ type: "danger", msg: "rl_timeframe" }]), { status: 200 })
        : standIn.fetch(url, init)
    const provider = createMailcowProvider({
      url: "https://mail.posta.example",
      apiKey: TEST_KEY,
      fetch,
    })
    await provider.addDomain({ domain: DOMAIN, maxMailboxes: 100, ...LIMITS })
    expect(
      await codeOf(
        provider.createMailbox({
          localPart: "ayse",
          domain: DOMAIN,
          name: "",
          password: PASSWORD,
          ...LIMITS,
        })
      )
    ).toBe("rejected")
    expect(standIn.boxes.size).toBe(0)
  })

  it("never puts the password or the key in an error, and refuses a weak password by code", async () => {
    const { provider } = setup()
    await provider.addDomain({ domain: DOMAIN, maxMailboxes: 100, ...LIMITS })
    let caught: unknown
    try {
      await provider.createMailbox({
        localPart: "ayse",
        domain: DOMAIN,
        name: "",
        password: "kisa1",
        ...LIMITS,
      })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(MailboxProviderError)
    expect(providerCodeOf(caught)).toBe("weak_password")
    const told = JSON.stringify(caught) + (caught as Error).message
    expect(told).not.toContain("kisa1")
    expect(told).not.toContain(TEST_KEY)
  })

  it("is unreachable on a refused key, a server error or no answer; follows no redirect", async () => {
    const answers: (() => Promise<Response>)[] = [
      () => Promise.resolve(new Response("", { status: 401 })),
      () => Promise.resolve(new Response("", { status: 502 })),
      () => Promise.reject(new TypeError("fetch failed")),
    ]
    for (const answer of answers) {
      let init: RequestInit | undefined
      const provider = createMailcowProvider({
        url: "https://mail.posta.example",
        apiKey: TEST_KEY,
        fetch: async (_url, given) => {
          init = given
          return answer()
        },
      })
      expect(await codeOf(provider.deleteMailbox(`a@${DOMAIN}`))).toBe("unreachable")
      expect(init?.redirect).toBe("error")
    }
  })

  it("reads a provider's error back after a workflow copied it", () => {
    const copy: unknown = JSON.parse(
      JSON.stringify({ message: new MailboxProviderError("exists").message })
    )
    expect(providerCodeOf(copy)).toBe("exists")
    expect(providerCodeOf({ message: "mailbox_provider.unknown" })).toBeNull()
    expect(providerCodeOf(new Error("boom"))).toBeNull()
  })
})
