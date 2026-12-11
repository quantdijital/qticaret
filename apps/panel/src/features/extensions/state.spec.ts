import { describe, expect, it } from "vitest"
import type { FeatureState } from "@/features/settings/api/features"
import type { IntegrationView } from "@/features/settings/api/integrations"
import type { ProviderAccount } from "@/features/settings/api/payments"
import type { ExtensionFacts } from "./facts"
import { EXTENSIONS, EXTENSION_CATEGORIES, extensionById } from "./registry"
import type { Viewer } from "./state"
import { canSwitch, countsOf, viewOf, viewsOf } from "./state"

const tenant = (key: string, enabled: boolean): FeatureState => ({
  key,
  default: false,
  owner: "tenant",
  enabled,
})
const pkg = (key: string, granted: boolean, enabled = granted): FeatureState => ({
  key,
  default: false,
  owner: "package",
  granted,
  enabled,
})
const row = (id: string, state: IntegrationView["state"], code?: string): IntegrationView => ({
  id,
  group: "payments",
  state,
  notes: code ? [{ code }] : [],
  test: null,
  failures: [],
})
const account = (provider: string, state: ProviderAccount["state"]): ProviderAccount => ({
  provider,
  state,
  settings: null,
  secrets: {},
  secrets_version: 1,
  verified_at: null,
  updated_at: null,
})

const OWNER: Viewer = { isOwner: true, can: () => true }
const ADMIN: Viewer = { isOwner: false, can: (capability) => capability !== "migration" }

const FACTS: ExtensionFacts = {
  features: [
    tenant("catalog.non_physical", false),
    tenant("catalog.booking", true),
    tenant("ai.reviews", true),
    pkg("marketplaces.trendyol", true),
    pkg("marketplaces.n11", false),
    { key: "sales.international_ready", default: false, owner: "platform", enabled: false },
  ],
  overview: [
    row("paytr", "connected"),
    row("iyzico", "not_set_up"),
    row("aras", "attention", "rejected"),
  ],
  accounts: { accounts: [account("trendyol", "not_configured")] },
}

const view = (id: string, facts: ExtensionFacts = FACTS, viewer: Viewer = OWNER) =>
  viewOf(extensionById(id), facts, viewer)

describe("the registry", () => {
  it("gives every entry a known category and a unique id", () => {
    const ids = EXTENSIONS.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const entry of EXTENSIONS) {
      expect(EXTENSION_CATEGORIES, entry.id).toContain(entry.category)
      // A switch says what it calls
      expect(entry.kind !== "switch" || entry.toggle !== undefined, entry.id).toBe(true)
    }
  })
})

describe("viewOf", () => {
  it("reads a flag on and off, with a switch", () => {
    expect(view("booking")).toMatchObject({ status: "on", control: "switch", lock: null })
    expect(view("non_physical")).toMatchObject({ status: "off", control: "switch" })
  })

  it("says what a flag needs while that one is off (a warning, not a block)", () => {
    const booking = view("booking")
    expect(booking?.reading?.requires).toBe("non_physical")
    expect(booking && canSwitch(booking)).toBe(true)
  })

  it("leaves out a flag the backend does not list", () => {
    expect(view("preorder")).toBeNull()
  })

  it("offers an upgrade for a package flag the package does not grant", () => {
    expect(view("n11")).toMatchObject({ status: "not_in_package", control: "upgrade" })
  })

  it("holds an owner-only flag for anyone else, as Özellikler does", () => {
    expect(view("ai_reviews")).toMatchObject({ status: "on", lock: null })
    const admin = view("ai_reviews", FACTS, ADMIN)
    expect(admin).toMatchObject({ status: "on", lock: "owner_only", control: "switch" })
    expect(admin && canSwitch(admin)).toBe(false)
  })

  it("locks foreign sales until the platform's legal step", () => {
    const facts: ExtensionFacts = {
      ...FACTS,
      international: {
        international_sales: false,
        currency: "usd",
        countries: null,
        card_provider: "paytr",
        rate_type: "forex_selling",
        margin_percent: 0,
        rounding: "none",
        etgb_limit_warning: false,
      },
    }
    expect(view("international", facts)).toMatchObject({ status: "off", lock: "platform" })
  })

  it("reads accounts from the overview: connected, not set up, needing the shop", () => {
    expect(view("paytr")).toMatchObject({ status: "on", control: "manage" })
    expect(view("iyzico")).toMatchObject({ status: "off", control: "connect" })
    expect(view("aras")).toMatchObject({ status: "attention", control: "complete" })
    expect(view("aras")?.reading?.attention?.line.key).toBe("attention.rejected")
  })

  it("leaves out a carrier the overview does not offer (suspended, no platform app)", () => {
    expect(view("dhlecommerce")).toBeNull()
  })

  it("asks for a marketplace's account once its flag is on", () => {
    expect(view("trendyol")).toMatchObject({ status: "attention", control: "complete" })
    const connected = {
      ...FACTS,
      accounts: { accounts: [account("trendyol", "connected")] },
    }
    expect(view("trendyol", connected)).toMatchObject({ status: "on", control: "switch" })
  })

  it("asks for few PTT barcodes left", () => {
    const facts: ExtensionFacts = {
      ...FACTS,
      overview: [row("ptt", "connected")],
      ptt: { ranges: [], remaining: 40, total: 1000, low: true },
    }
    expect(view("ptt", facts)?.reading?.attention).toEqual({
      line: { key: "attention.pttLow", values: { count: "40" } },
      action: "actions.addRange",
    })
  })

  it("is loading while a source has not answered", () => {
    expect(view("installments", { features: FACTS.features ?? [] })).toMatchObject({
      status: "loading",
      reading: null,
    })
  })

  it("asks the bank account before the transfer switch", () => {
    const bank = {
      enabled: false,
      account_holder: "",
      bank_name: "",
      iban: "",
      deadline_hours: 24,
    }
    expect(view("bank_transfer", { ...FACTS, bank })).toMatchObject({ control: "complete" })
  })

  it("shows the migration only to a role that may move the shop in", () => {
    expect(view("wordpress")).toMatchObject({ status: "tool", control: "manage" })
    expect(view("wordpress", FACTS, ADMIN)).toBeNull()
  })
})

describe("countsOf", () => {
  it("counts the running, the waiting and those outside the package", () => {
    const counts = countsOf(viewsOf(FACTS, OWNER))
    expect(counts).toMatchObject({ on: 3, attention: 2, notInPackage: 1 })
  })
})
