import type { MedusaContainer } from "@medusajs/framework/types"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { CONTROL_PLANE_MODULE } from "../../modules/control-plane"
import { DEFAULT_PLAN_STATE } from "../../modules/control-plane/types"
import { MARKETING_AUTOMATIONS_MODULE } from "../../modules/marketing-automations"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import { automationsSection } from "../../modules/platform-settings/sections/automations"
import type { AutomationSettings } from "../../modules/platform-settings/sections"
import { brandOf } from "../../workflows/messaging/brand"
import { runAutomationWorkflow } from "../../workflows/marketing/automations/send"
import { enabledAutomations, runAutomations } from "../marketing-automations"

jest.mock("../../workflows/messaging/brand", () => ({ brandOf: jest.fn() }))
jest.mock("../../workflows/marketing/automations/send", () => ({
  runAutomationWorkflow: jest.fn(),
}))

const run = jest.fn()
const prune = jest.fn()
// 12:00 in Türkiye
const NOON = new Date("2026-11-30T09:00:00Z")
const NIGHT = new Date("2026-11-30T21:00:00Z")

function shop(settings: Partial<AutomationSettings>, status: TenantStatus = "active") {
  const services: Record<string, unknown> = {
    [CONTROL_PLANE_MODULE]: {
      planState: () => Promise.resolve({ ...DEFAULT_PLAN_STATE(true), status }),
    },
    [PLATFORM_SETTINGS_MODULE]: {
      getSection: () => Promise.resolve({ ...automationsSection.defaults, ...settings }),
    },
    [MARKETING_AUTOMATIONS_MODULE]: { pruneBefore: prune },
  }
  return { resolve: (key: string) => services[key] } as unknown as MedusaContainer
}

beforeEach(() => {
  run.mockResolvedValue({ result: { outcomes: {}, stopped: null } })
  prune.mockResolvedValue(0)
  jest.mocked(runAutomationWorkflow).mockReturnValue({ run } as never)
  jest.mocked(brandOf).mockResolvedValue({ storefrontUrl: "https://magaza.example" } as never)
})
afterEach(() => {
  jest.clearAllMocks()
})

describe("the marketing automations job", () => {
  it("is off by default: a shop that does nothing sends nothing new", async () => {
    expect(enabledAutomations(automationsSection.defaults)).toEqual([])
    await runAutomations(shop({}), NOON)
    expect(run).not.toHaveBeenCalled()
  })

  it("runs each automation turned on, in order", async () => {
    await runAutomations(shop({ welcome_enabled: true, price_drop_enabled: true }), NOON)
    expect(
      run.mock.calls.map(([call]) => (call as { input: { automation: string } }).input.automation)
    ).toEqual(["welcome", "price_drop"])
  })

  it("sends nothing at night, nor while the shop is restricted or suspended", async () => {
    await runAutomations(shop({ welcome_enabled: true }), NIGHT)
    await runAutomations(shop({ welcome_enabled: true }, "restricted"), NOON)
    await runAutomations(shop({ welcome_enabled: true }, "suspended"), NOON)
    expect(run).not.toHaveBeenCalled()
    // The old rows are pruned whatever the hour
    expect(prune).toHaveBeenCalledTimes(3)
  })

  it("sends nothing without a storefront to link to", async () => {
    jest.mocked(brandOf).mockResolvedValue({ storefrontUrl: null } as never)
    await runAutomations(shop({ welcome_enabled: true }), NOON)
    expect(run).not.toHaveBeenCalled()
  })

  it("stops the run when the credits are spent", async () => {
    run.mockResolvedValue({ result: { outcomes: { no_credits: 1 }, stopped: "no_credits" } })
    await runAutomations(shop({ welcome_enabled: true, winback_enabled: true }), NOON)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
