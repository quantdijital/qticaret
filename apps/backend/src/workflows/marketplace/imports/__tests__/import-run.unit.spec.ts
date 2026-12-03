import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { importOptionsSchema } from "../../../../lib/marketplaces/import/types"
import type { WorkContext } from "../create"
import { alreadyAdopted } from "../import-run"
import type { ItemRow } from "../runs"

/**
 * PR #683 review D2: an item with no listing key whose product was made by
 * an earlier try (the job died after it) finds that product by its mark
 * (the channel and the group's key) and is not made twice.
 */

const raw = jest.fn<Promise<{ rows: { id: string }[] }>, [string, unknown[]]>()
const listings = jest.fn<Promise<unknown[]>, unknown[]>()
jest.mock("../../listings-context", () => ({
  marketplaceOf: () => ({ listMarketplaceListings: (...args: unknown[]) => listings(...args) }),
}))

const container = {
  resolve: (key: string) => {
    if (key === ContainerRegistrationKeys.PG_CONNECTION) {
      return { raw }
    }
    throw new Error(`unexpected ${key}`)
  },
}

const work = (): WorkContext => ({
  container,
  channel: "n11",
  options: importOptionsSchema.parse({}),
  taxonomy: {} as WorkContext["taxonomy"],
  pace: {} as WorkContext["pace"],
  job_id: null,
  actor_id: null,
  at: new Date("2026-12-03T10:00:00Z"),
})

const item = (over: Partial<ItemRow> = {}): ItemRow =>
  ({
    id: "mpimi_1",
    run_id: "mpimr_2",
    remote_key: "G-77",
    action: "create",
    variants: [{ listing_key: null, barcode: null, stock_code: null, match: null }],
    ...over,
  }) as ItemRow

beforeEach(() => {
  jest.clearAllMocks()
})

describe("an item an earlier try made (review D2)", () => {
  it("finds the earlier product by the channel and the group's key, whatever run", async () => {
    raw.mockResolvedValue({ rows: [{ id: "prod_earlier" }] })
    expect(await alreadyAdopted(work(), item())).toEqual({
      product_id: "prod_earlier",
      held: false,
    })
    const [sql, bindings] = raw.mock.calls[0] ?? ["", []]
    expect(sql).toContain("'marketplace_import' ->> 'channel'")
    expect(sql).toContain("'marketplace_import' ->> 'group_key'")
    expect(sql).toContain("deleted_at IS NULL")
    expect(bindings).toEqual(["n11", "G-77"])
    expect(listings).not.toHaveBeenCalled()
  })

  it("makes the product when no earlier try left one", async () => {
    raw.mockResolvedValue({ rows: [] })
    expect(await alreadyAdopted(work(), item())).toBeNull()
  })

  it("takes a link only to the very product an earlier import made (walk defect 3)", async () => {
    raw.mockResolvedValue({ rows: [{ id: "prod_made" }] })
    expect(
      await alreadyAdopted(work(), item({ action: "link", target_product_id: "prod_other" }))
    ).toBeNull()
    expect(
      await alreadyAdopted(work(), item({ action: "link", target_product_id: "prod_made" }))
    ).toEqual({ product_id: "prod_made", held: false })
  })
})
