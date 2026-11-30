import { supportStateOf } from "@qticaret/types/control-plane"
import { istanbulDayStart } from "../sql"

describe("the support desk's day and state", () => {
  it("starts a shop's day at Istanbul's midnight", () => {
    expect(istanbulDayStart(new Date("2026-11-30T20:59:59Z")).toISOString()).toBe(
      "2026-11-29T21:00:00.000Z"
    )
    expect(istanbulDayStart(new Date("2026-11-30T21:00:00Z")).toISOString()).toBe(
      "2026-11-30T21:00:00.000Z"
    )
    // As a workflow step receives it: serialized
    expect(istanbulDayStart("2026-11-30T20:59:59.000Z").toISOString()).toBe(
      "2026-11-29T21:00:00.000Z"
    )
  })

  it("says who owes the next word", () => {
    expect(supportStateOf({ status: "open", last_public_from: "shop" })).toBe("waiting_staff")
    expect(supportStateOf({ status: "open", last_public_from: "staff" })).toBe("waiting_shop")
    expect(supportStateOf({ status: "closed", last_public_from: "staff" })).toBe("closed")
  })
})
