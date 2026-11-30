import { CAMPAIGN_STATUSES } from "../../../modules/campaigns/models/campaign"
import { ConflictError, ValidationError } from "../../errors"
import { assertTranslatable } from "../translatable"

describe("assertTranslatable (docs/27 M3)", () => {
  it("lets an e-mail draft be translated", () => {
    expect(() => {
      assertTranslatable({ channel: "email", status: "draft" })
    }).not.toThrow()
  })

  it.each(CAMPAIGN_STATUSES.filter((status) => status !== "draft"))(
    "refuses a %s campaign as locked, before any credit is spent",
    (status) => {
      const call = () => {
        assertTranslatable({ channel: "email", status })
      }
      expect(call).toThrow(ConflictError)
      expect(call).toThrow("conflict: campaigns.locked")
    }
  )

  it("refuses an SMS campaign", () => {
    expect(() => {
      assertTranslatable({ channel: "sms", status: "draft" })
    }).toThrow(ValidationError)
  })
})
