import { createMemoryStore } from "@qticaret/server-kit"
import { unescapeAttribute } from "../../../lib/email-metrics/rewrite"
import { readMark, signMark } from "../../../lib/email-metrics/token"
import { EMAIL_METRICS_MODULE } from "../../../modules/email-metrics"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import { eraseEngagements } from "../customer-data"
import { measureEmail } from "../measure"
import { recordClick, recordOpen } from "../record"

const env: { BACKEND_URL?: string | undefined; PII_HASH_KEY: string } = {
  BACKEND_URL: "https://api.shop.example",
  PII_HASH_KEY: "ab".repeat(32),
}
jest.mock("../../../lib/env", () => ({ parseEnv: () => env }))
// The repeat lock's store, forgotten where a test replays one mark on purpose
const mockLock = { store: createMemoryStore() }
jest.mock("../../../api/http/rate-limit", () => ({ sharedRateLimitStore: () => mockLock.store }))
const forget = () => {
  mockLock.store = createMemoryStore()
}

const PERSON = "c".repeat(64)
const CONTENT = {
  subject: "Kampanya",
  html: `<html><body><a href="https://shop.example/urun">Ürün</a><a href="https://shop.example/cik?t=1">Çık</a></body></html>`,
  text: "Ürün https://shop.example/urun",
}

function world(settings: { measure: boolean; person: boolean }, consented: boolean) {
  const metrics = { countSent: jest.fn(), countMark: jest.fn(), noteEngagement: jest.fn() }
  const consents = jest.fn(() => Promise.resolve(consented ? [{ id: "mcons_1" }] : []))
  const services: Record<string, unknown> = {
    [PLATFORM_SETTINGS_MODULE]: {
      getSection: () =>
        Promise.resolve({
          email_measure_enabled: settings.measure,
          email_person_tracking: settings.person,
        }),
    },
    [MESSAGING_MODULE]: { listMessageConsents: consents },
    [EMAIL_METRICS_MODULE]: metrics,
  }
  return { container: { resolve: (name: string) => services[name] }, metrics, consents }
}

const input = {
  template: "marketing.campaign",
  key: "camp_01ABC",
  recipientHash: PERSON,
  keep: ["https://shop.example/cik?t=1"],
}

/** The open mark the measured HTML carries. */
function openMarkOf(html: string): string {
  const src = /src="([^"]*email-track\/open[^"]*)"/.exec(html)?.[1] ?? ""
  return new URL(unescapeAttribute(src)).searchParams.get("t") ?? ""
}

describe("person-level rows only with the setting and the consent (docs/27 M5)", () => {
  beforeEach(() => {
    env.BACKEND_URL = "https://api.shop.example"
    forget()
  })

  it("adds nothing when the shop does not measure, or has no public address", async () => {
    const off = world({ measure: false, person: true }, true)
    expect(await measureEmail(off.container, CONTENT, input)).toBeNull()
    env.BACKEND_URL = undefined
    const on = world({ measure: true, person: false }, false)
    expect(await measureEmail(on.container, CONTENT, input)).toBeNull()
  })

  it("names no one by default, even for a consenting recipient", async () => {
    const { container, consents, metrics } = world({ measure: true, person: false }, true)
    const measured = await measureEmail(container, CONTENT, input)
    expect(measured).not.toBeNull()
    expect(consents).not.toHaveBeenCalled()
    const mark = readMark("open", openMarkOf(measured?.content.html ?? ""))
    expect(mark).toMatchObject({ key: "campaign:camp_01ABC", person: null })
    // The way out is never rewritten, the text part stays
    expect(measured?.content.html).toContain(`href="https://shop.example/cik?t=1"`)
    expect(measured?.content.text).toBe(CONTENT.text)
    await measured?.sent()
    expect(metrics.countSent).toHaveBeenCalledWith({
      key: "campaign:camp_01ABC",
      source: "campaign",
      ref: "camp_01ABC",
      period: null,
    })
  })

  it("names the recipient only with the setting on and their consent", async () => {
    const without = world({ measure: true, person: true }, false)
    const plain = await measureEmail(without.container, CONTENT, input)
    expect(readMark("open", openMarkOf(plain?.content.html ?? ""))?.person).toBeNull()
    const both = world({ measure: true, person: true }, true)
    const named = await measureEmail(both.container, CONTENT, input)
    expect(readMark("open", openMarkOf(named?.content.html ?? ""))?.person).toBe(PERSON)
  })

  it("counts an open, and writes the person's row only while both still stand", async () => {
    const named = await measureEmail(
      world({ measure: true, person: true }, true).container,
      CONTENT,
      input
    )
    const mark = openMarkOf(named?.content.html ?? "")

    const stands = world({ measure: true, person: true }, true)
    await recordOpen(stands.container, mark)
    expect(stands.metrics.countMark).toHaveBeenCalledWith(
      "campaign:camp_01ABC",
      "open",
      expect.any(Number)
    )
    expect(stands.metrics.noteEngagement).toHaveBeenCalledWith({
      metric_key: "campaign:camp_01ABC",
      recipient_hash: PERSON,
      kind: "open",
    })

    const settingOff = world({ measure: true, person: false }, true)
    forget()
    await recordOpen(settingOff.container, mark)
    expect(settingOff.metrics.countMark).toHaveBeenCalled()
    expect(settingOff.metrics.noteEngagement).not.toHaveBeenCalled()

    const withdrawn = world({ measure: true, person: true }, false)
    forget()
    await recordOpen(withdrawn.container, mark)
    expect(withdrawn.metrics.countMark).toHaveBeenCalled()
    expect(withdrawn.metrics.noteEngagement).not.toHaveBeenCalled()

    const stopped = world({ measure: false, person: true }, true)
    forget()
    await recordOpen(stopped.container, mark)
    expect(stopped.metrics.countMark).not.toHaveBeenCalled()
  })

  it("ignores a forged open and leads a click only where the message linked", async () => {
    const { container, metrics } = world({ measure: true, person: false }, false)
    await recordOpen(container, "forged.mark.-.x")
    expect(metrics.countMark).not.toHaveBeenCalled()

    const measured = await measureEmail(container, CONTENT, input)
    const href = /href="([^"]*email-track\/click[^"]*)"/.exec(measured?.content.html ?? "")?.[1]
    const link = new URL(unescapeAttribute(href ?? ""))
    const token = link.searchParams.get("t")
    expect(await recordClick(container, token, "https://evil.example/")).toBeNull()
    expect(await recordClick(container, token, "javascript:alert(1)")).toBeNull()
    expect(metrics.countMark).not.toHaveBeenCalled()
    expect(await recordClick(container, token, link.searchParams.get("u"))).toBe(
      "https://shop.example/urun"
    )
    expect(metrics.countMark).toHaveBeenCalledWith(
      "campaign:camp_01ABC",
      "click",
      expect.any(Number)
    )
  })

  it("counts a message's mark once a minute, and an expired mark not at all", async () => {
    const { container, metrics } = world({ measure: true, person: false }, false)
    const measured = await measureEmail(container, CONTENT, input)
    const mark = openMarkOf(measured?.content.html ?? "")
    await recordOpen(container, mark)
    await recordOpen(container, mark)
    await recordOpen(container, mark)
    expect(metrics.countMark).toHaveBeenCalledTimes(1)

    const now = Math.floor(Date.now() / 1000)
    const old = {
      key: "campaign:camp_01ABC",
      nonce: "oldoldoldoldoldo",
      person: null,
      exp: now - 1,
    }
    await recordOpen(container, signMark("open", old))
    expect(metrics.countMark).toHaveBeenCalledTimes(1)
    const url = "https://shop.example/urun"
    // An expired click still leads where the message linked, uncounted
    expect(await recordClick(container, signMark("click", old, url), url)).toBe(url)
    expect(metrics.countMark).toHaveBeenCalledTimes(1)
  })
})

describe("a KVKK erasure withdraws measurement consent (docs/27 M5)", () => {
  it("revokes each address's email_tracking consent and removes their rows", async () => {
    const revokeByHash = jest.fn(() => Promise.resolve({ changed: true }))
    const eraseRecipients = jest.fn(() => Promise.resolve(2))
    const services: Record<string, unknown> = {
      [MESSAGING_MODULE]: {
        recipientOf: (_channel: string, address: string) =>
          address.includes("@") ? { hash: address === "a@x.com" ? "h1" : "h2" } : null,
        revokeByHash,
      },
      [EMAIL_METRICS_MODULE]: { eraseRecipients },
    }
    const container = { resolve: (name: string) => services[name] }
    expect(await eraseEngagements(container, ["a@x.com", "b@x.com", "bozuk"])).toBe(2)
    expect(revokeByHash.mock.calls).toEqual([
      ["email_tracking", "h1", "panel", { reason: "kvkk_erasure" }],
      ["email_tracking", "h2", "panel", { reason: "kvkk_erasure" }],
    ])
    expect(eraseRecipients).toHaveBeenCalledWith(["h1", "h2"])
  })
})
