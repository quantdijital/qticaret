import { PLATFORM_FLAGS } from "@qticaret/types/control-plane"
import { featureDefinition } from "../../../modules/platform-settings/features"
import { CHANNELS, channelFlag } from "../channels"
import { MARKETPLACE_CHANNELS } from "../types"

describe("each marketplace channel's own platform flag", () => {
  it("names one flag per channel, `marketplaces.<channel>`, registered and off by default", () => {
    expect(Object.keys(CHANNELS).sort()).toEqual([...MARKETPLACE_CHANNELS].sort())
    for (const channel of MARKETPLACE_CHANNELS) {
      const flag = channelFlag(channel)
      expect(flag).toBe(`marketplaces.${channel}`)
      expect(featureDefinition(flag)).toMatchObject({ default: false, owner: "platform" })
      expect(PLATFORM_FLAGS.find((each) => each.key === flag)).toMatchObject({ default: false })
    }
  })
})
