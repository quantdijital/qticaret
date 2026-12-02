import { DEFAULT_SALES_CHANNEL_NAME } from "../constants"
import { ENGINE_SALES_CHANNEL, salesChannelRename } from "../sales-channel"

describe("salesChannelRename", () => {
  it("replaces the engine's name and description on a new shop", () => {
    expect(salesChannelRename({ id: "sc_1", ...ENGINE_SALES_CHANNEL })).toEqual({
      name: DEFAULT_SALES_CHANNEL_NAME,
      description: null,
    })
  })

  it("keeps a name the shop chose, clearing only the engine's description", () => {
    expect(
      salesChannelRename({ id: "sc_1", name: "Mağaza", description: "Created by Medusa" })
    ).toEqual({ description: null })
  })

  it("leaves an already renamed channel alone (rerun)", () => {
    expect(
      salesChannelRename({ id: "sc_1", name: DEFAULT_SALES_CHANNEL_NAME, description: null })
    ).toBeNull()
    expect(salesChannelRename({ id: "sc_1", name: "Toptan", description: "Bayiler" })).toBeNull()
  })
})
