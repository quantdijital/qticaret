import { readTenantResult, storefrontKeyResultSchema } from "@qticaret/types/control-plane"
import storefrontKey from "../storefront-key"
import { defaultSalesChannelIdOf, ensureChannelOnlyKey } from "../../lib/storefront/publishable-key"

jest.mock("../../lib/storefront/publishable-key", () => ({
  LOCAL_STOREFRONT_KEY_TITLE: "Vitrin",
  defaultSalesChannelIdOf: jest.fn(),
  ensureChannelOnlyKey: jest.fn(),
}))

const channelOf = defaultSalesChannelIdOf as jest.MockedFunction<typeof defaultSalesChannelIdOf>
const ensure = ensureChannelOnlyKey as jest.MockedFunction<typeof ensureChannelOnlyKey>

async function printedBy(): Promise<unknown> {
  const write = jest.spyOn(process.stdout, "write").mockImplementation(() => true)
  try {
    await storefrontKey({ container: {} } as never)
    return readTenantResult(write.mock.calls.map((call) => String(call[0])).join(""))
  } finally {
    write.mockRestore()
  }
}

describe("tenant:storefront-key (F16)", () => {
  beforeEach(() => {
    channelOf.mockReset()
    ensure.mockReset()
  })

  it("prints the storefront's key on the default sales channel, made or found", async () => {
    channelOf.mockResolvedValue("sc_1")
    ensure.mockResolvedValue({ id: "apk_1", token: "pk_abcdef0123456789" })

    expect(storefrontKeyResultSchema.parse(await printedBy())).toEqual({
      status: "ready",
      publishable_key: "pk_abcdef0123456789",
    })
    expect(ensure).toHaveBeenCalledWith({}, "Vitrin", "sc_1")
  })

  it("says so when the store has no default sales channel yet, making nothing", async () => {
    channelOf.mockResolvedValue(null)

    expect(storefrontKeyResultSchema.parse(await printedBy())).toEqual({
      status: "no_sales_channel",
    })
    expect(ensure).not.toHaveBeenCalled()
  })

  it("prints no result when the key comes back without a token", async () => {
    channelOf.mockResolvedValue("sc_1")
    ensure.mockResolvedValue({ id: "apk_1", token: "" })
    const write = jest.spyOn(process.stdout, "write").mockImplementation(() => true)
    try {
      await expect(storefrontKey({ container: {} } as never)).rejects.toThrow("no token")
      expect(write).not.toHaveBeenCalled()
    } finally {
      write.mockRestore()
    }
  })
})
