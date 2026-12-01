import { listIssues } from "../status"

/** The Issues tab's list: narrowed on the server, a listing's issue carrying its product. */

const service = {
  listAndCountMarketplaceIssues: jest.fn(),
  listMarketplaceListings: jest.fn(),
}
jest.mock("../catalog", () => ({ marketplaceOf: () => service }))

const container = { resolve: jest.fn() }
const issue = (id: string, subject_type: string, subject_id: string) => ({
  id,
  subject_type,
  subject_id,
  code: "rejected",
})

beforeEach(() => {
  jest.clearAllMocks()
  service.listAndCountMarketplaceIssues.mockResolvedValue([[], 0])
  service.listMarketplaceListings.mockResolvedValue([])
})

const filtersOf = () =>
  (service.listAndCountMarketplaceIssues.mock.calls[0] as [Record<string, unknown>])[0]

it("asks for the state, the kind and the subject chosen", async () => {
  await listIssues(container, "trendyol", {
    status: "resolved",
    trigger: "listing_rejected",
    subject_type: "listing",
    limit: 50,
    offset: 0,
  })
  expect(filtersOf()).toEqual({
    channel: "trendyol",
    market: "default",
    resolved_at: { $ne: null },
    trigger_type: "listing_rejected",
    subject_type: "listing",
  })
})

it("leaves out what is not chosen; open ones by their missing resolution", async () => {
  await listIssues(container, "trendyol", { status: "open", limit: 50, offset: 0 })
  expect(filtersOf()).toEqual({ channel: "trendyol", market: "default", resolved_at: null })
  service.listAndCountMarketplaceIssues.mockClear()
  await listIssues(container, "trendyol", { status: "all", limit: 50, offset: 0 })
  expect(filtersOf()).toEqual({ channel: "trendyol", market: "default" })
})

it("gives a listing's issue its product, and none to the others", async () => {
  service.listAndCountMarketplaceIssues.mockResolvedValue([
    [issue("mpiss_1", "listing", "variant_1"), issue("mpiss_2", "account", "trendyol")],
    2,
  ])
  service.listMarketplaceListings.mockResolvedValue([
    { variant_id: "variant_1", product_id: "prod_1" },
  ])
  const { issues, count } = await listIssues(container, "trendyol", {
    status: "open",
    limit: 50,
    offset: 0,
  })
  expect(count).toBe(2)
  expect(issues.map((row) => row.product_id)).toEqual(["prod_1", null])
  expect(service.listMarketplaceListings).toHaveBeenCalledWith(
    expect.objectContaining({ variant_id: ["variant_1"] }),
    expect.anything()
  )
})
