import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type * as Client from "../client"
import type { AnalyticsEvent } from "../events"
import { fakeBrowser, ga4Events, metaCalls } from "../../../test/fake-browser"

const view: AnalyticsEvent = {
  name: "view_item",
  value: 10,
  items: [{ id: "variant_1", name: "A", price: 10, quantity: 1 }],
}

let client: typeof Client

beforeEach(async () => {
  vi.resetModules()
  client = await import("../client")
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Meta's pixel on a fallback storefront (adr/0091 addendum, owner decision 2026-12-03)", () => {
  const tags = { ga4: null, meta: "1234567890", adSignals: true, amounts: true }
  const platformDomains = ["platform.example", "vitrin.example"]

  it.each([
    "https://atolye-vitrin.platform.example/urun/gomlek",
    "https://atolye.vitrin.example/urun/gomlek",
  ])("loads no script, queues no call and sends nothing at %s", (href) => {
    const { scripts, win } = fakeBrowser(href)
    client.configureAnalytics({ ...tags, platformDomains }, "n0nce")
    client.track(view)
    expect(scripts).toEqual([])
    expect(win["fbq"]).toBeUndefined()
    expect(metaCalls(win)).toEqual([])
  })

  it("loads it on the shop's own domain as before", () => {
    const { scripts, win } = fakeBrowser("https://www.atolye-bicak.example/urun/gomlek")
    client.configureAnalytics({ ...tags, platformDomains }, "n0nce")
    client.track(view)
    expect(scripts).toEqual([
      { src: "https://connect.facebook.net/en_US/fbevents.js", nonce: "n0nce", async: true },
    ])
    expect(metaCalls(win).at(-1)?.[1]).toBe("ViewContent")
  })

  it.each([
    ["the platform's domains set", platformDomains],
    ["no platform domain (development)", []],
  ])("loads it on localhost as before, with %s", (_, domains) => {
    const { scripts, win } = fakeBrowser("http://localhost:8000/urun/gomlek")
    client.configureAnalytics({ ...tags, platformDomains: domains }, undefined)
    client.track(view)
    expect(scripts.map((script) => script.src)).toEqual([
      "https://connect.facebook.net/en_US/fbevents.js",
    ])
    expect(metaCalls(win).at(-1)?.[1]).toBe("ViewContent")
  })

  it("still measures with GA4 on the fallback host when both are connected", () => {
    const { scripts, win } = fakeBrowser("https://atolye-vitrin.platform.example/urun/gomlek")
    client.configureAnalytics({ ...tags, ga4: "G-ABC123", platformDomains }, undefined)
    client.track(view)
    expect(scripts.map((script) => script.src)).toEqual([
      "https://www.googletagmanager.com/gtag/js?id=G-ABC123",
    ])
    expect(win["fbq"]).toBeUndefined()
    expect(ga4Events(win).map(([name]) => name)).toEqual(["view_item"])
  })
})
