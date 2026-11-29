import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { GET } from "../route"

const managed = { value: false }
jest.mock("../../../../lib/control-plane/config", () => ({
  controlPlaneConfig: () => ({ managed: managed.value }),
}))
jest.mock("../../../http/dev-routes", () => ({ assertDevelopment: jest.fn() }))

type Key = { id: string; token: string } | null
const titled = jest.fn<Promise<Key>, unknown[]>()
const ensure = jest.fn<Promise<Key>, unknown[]>()
const channel = jest.fn<Promise<string | null>, unknown[]>()
jest.mock("../../../../lib/storefront/publishable-key", () => ({
  LOCAL_STOREFRONT_KEY_TITLE: "Vitrin",
  publishableKeyTitled: (...args: unknown[]) => titled(...args),
  ensurePublishableKey: (...args: unknown[]) => ensure(...args),
  defaultSalesChannelIdOf: (...args: unknown[]) => channel(...args),
}))

async function ask(): Promise<unknown> {
  const json = jest.fn<undefined, [unknown]>()
  await GET({ scope: {} } as unknown as MedusaRequest, { json } as unknown as MedusaResponse)
  return json.mock.calls[0]?.[0]
}

describe("GET /dev/storefront-key (adr/0046 §13, adr/0061 Ek 2026-11-29)", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    managed.value = false
    channel.mockResolvedValue("sc_1")
    ensure.mockResolvedValue({ id: "apk_2", token: "pk_shop" })
  })

  it("answers the demo store's key, making nothing", async () => {
    titled.mockResolvedValue({ id: "apk_1", token: "pk_demo" })
    managed.value = true
    expect(await ask()).toEqual({ publishable_key: "pk_demo" })
    expect(titled).toHaveBeenCalledWith({}, "Demo storefront")
    expect(ensure).not.toHaveBeenCalled()
  })

  it("leaves the main development shop without a demo as it is: no key, nothing made", async () => {
    titled.mockResolvedValue(null)
    expect(await ask()).toEqual({ publishable_key: null })
    expect(ensure).not.toHaveBeenCalled()
  })

  it("gives a shop the control plane set up its own key on its default channel", async () => {
    titled.mockResolvedValue(null)
    managed.value = true
    expect(await ask()).toEqual({ publishable_key: "pk_shop" })
    expect(ensure).toHaveBeenCalledWith({}, "Vitrin", "sc_1")
  })

  it("makes none for a managed shop without a default channel", async () => {
    titled.mockResolvedValue(null)
    managed.value = true
    channel.mockResolvedValue(null)
    expect(await ask()).toEqual({ publishable_key: null })
    expect(ensure).not.toHaveBeenCalled()
  })
})
