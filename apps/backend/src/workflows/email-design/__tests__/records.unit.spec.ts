import { BATCH_PREFIX } from "../../promotions/code-batches"
import { promotionCodes } from "../records"

const NOW = new Date("2026-11-30T12:00:00Z")
const DAY = 24 * 60 * 60 * 1000

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  code: id.toUpperCase(),
  status: "active",
  is_automatic: false,
  limit: null,
  used: 0,
  campaign: null,
  ...extra,
})

const ROWS = [
  row("live"),
  row("open_ended", { campaign: { starts_at: null, ends_at: null } }),
  row("future", { campaign: { starts_at: new Date(NOW.getTime() + DAY), ends_at: null } }),
  row("ending", { campaign: { ends_at: new Date(NOW.getTime() + DAY).toISOString() } }),
  row("ended", { campaign: { ends_at: new Date(NOW.getTime() - DAY) } }),
  row("draft", { status: "draft" }),
  row("inactive", { status: "inactive" }),
  row("automatic", { is_automatic: true }),
  row("nocode", { code: null }),
  row("used_up", { limit: 10, used: 10 }),
  row("single", { limit: 1 }),
  row("batch", { campaign: { campaign_identifier: `${BATCH_PREFIX}x` } }),
]

const container = {
  resolve: () => ({
    graph: ({ filters }: { filters: { id: string[] } }) =>
      Promise.resolve({ data: ROWS.filter((each) => filters.id.includes(each.id)) }),
  }),
}

describe("promotionCodes (security review: only live codes go out)", () => {
  it("keeps active, coded promotions whose campaign has not ended", async () => {
    const codes = await promotionCodes(
      container as never,
      ROWS.map((each) => each.id),
      NOW
    )
    expect([...codes.keys()].sort()).toEqual(["ending", "future", "live", "open_ended"])
    expect(codes.get("live")).toBe("LIVE")
  })

  it("leaves out a draft, inactive, ended, automatic, used-up or one-person code", async () => {
    const codes = await promotionCodes(
      container as never,
      ["ended", "draft", "inactive", "automatic", "nocode", "used_up", "single", "batch"],
      NOW
    )
    expect(codes.size).toBe(0)
  })

  it("reads nothing for no ids", async () => {
    expect((await promotionCodes(container as never, [], NOW)).size).toBe(0)
  })
})
