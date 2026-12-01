import { pauseChannel, resumeChannel } from "../channel-pause"

/** The shop's own pause (adr/0092 §7): its two modes, its end, and the states not its own. */

const service = {
  listMarketplaceChannels: jest.fn(),
  updateMarketplaceChannels: jest.fn<Promise<void>, [Record<string, unknown>]>(),
}
jest.mock("../listings-context", () => ({ marketplaceOf: () => service }))

const container = { resolve: jest.fn() }
const at = new Date("2026-12-02T10:00:00Z")
const channelIs = (state: string) =>
  service.listMarketplaceChannels.mockResolvedValue([{ id: "mpch_1", state }])

beforeEach(() => {
  jest.clearAllMocks()
})

it("pauses as it is or with stock sent as 0, and brings the stock run early", async () => {
  channelIs("active")
  await expect(pauseChannel(container, "trendyol", "keep", at)).resolves.toEqual({
    state: "paused",
  })
  expect(service.updateMarketplaceChannels).toHaveBeenLastCalledWith({
    id: "mpch_1",
    state: "paused",
    state_changed_at: at,
    stock_dirty_at: at,
  })
  channelIs("paused")
  await expect(pauseChannel(container, "trendyol", "zero", at)).resolves.toEqual({
    state: "paused_zero",
  })
  expect(service.updateMarketplaceChannels).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: "paused_zero" })
  )
})

it("resumes a paused channel and leaves an active one as it is", async () => {
  channelIs("paused_zero")
  await expect(resumeChannel(container, "trendyol", at)).resolves.toEqual({ state: "active" })
  expect(service.updateMarketplaceChannels).toHaveBeenCalledWith(
    expect.objectContaining({ id: "mpch_1", state: "active" })
  )
  service.updateMarketplaceChannels.mockClear()
  channelIs("active")
  await expect(resumeChannel(container, "trendyol", at)).resolves.toEqual({ state: "active" })
  expect(service.updateMarketplaceChannels).not.toHaveBeenCalled()
})

it.each(["suspended_auth", "suspended_plan"])(
  "neither pauses nor resumes a channel stopped by %s",
  async (state) => {
    channelIs(state)
    await expect(pauseChannel(container, "trendyol", "keep", at)).rejects.toThrow(
      "marketplaces.pause_not_allowed"
    )
    await expect(resumeChannel(container, "trendyol", at)).rejects.toThrow(
      "marketplaces.pause_not_allowed"
    )
    expect(service.updateMarketplaceChannels).not.toHaveBeenCalled()
  }
)

it("answers a channel never connected as not connected", async () => {
  service.listMarketplaceChannels.mockResolvedValue([])
  await expect(pauseChannel(container, "n11", "keep", at)).rejects.toThrow(
    "marketplaces.not_connected"
  )
})
