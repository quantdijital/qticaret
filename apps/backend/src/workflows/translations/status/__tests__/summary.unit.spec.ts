import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { translationStatuses } from "../measure"
import { SUMMARY_SCAN_CAP, translationSummary } from "../summary"
import { SUMMARY_CACHE_MS, cachedMeasure, clearTranslationSummaryCache } from "../summary-cache"

jest.mock("../measure", () => ({
  translationStatuses: jest.fn(),
}))

const statuses = translationStatuses as jest.MockedFunction<typeof translationStatuses>

/** A shop with `counts[entity]` records of each entity, read 200 at a time. */
function containerOf(counts: Record<string, number>) {
  const graph = jest.fn(
    ({ entity, pagination }: { entity: string; pagination: { skip: number; take: number } }) => {
      const count = counts[entity] ?? 0
      const size = Math.max(0, Math.min(pagination.take, count - pagination.skip))
      const data = Array.from({ length: size }, (_, i) => ({
        id: `${entity}_${String(pagination.skip + i)}`,
        title: "T",
        name: "N",
      }))
      return Promise.resolve({ data, metadata: { count } })
    }
  )
  return {
    graph,
    container: {
      resolve: (key: string) => {
        if (key !== ContainerRegistrationKeys.QUERY) {
          throw new Error(key)
        }
        return { graph }
      },
    } as never,
  }
}

describe("translationSummary", () => {
  beforeEach(() => {
    clearTranslationSummaryCache()
    statuses.mockReset()
    // Every record incomplete, its slug missing
    statuses.mockImplementation((_container, _type, ids) =>
      Promise.resolve(
        ids.map((id) => ({
          id,
          required: 1,
          translated: 0,
          missing: ["slug"],
          has_path: false,
          complete: false,
        }))
      )
    )
  })

  it("scans only the kind asked for", async () => {
    const { container, graph } = containerOf({ brand: 3, product: 5 })
    const summary = await translationSummary(container, "en", {
      entity_type: "brand",
      offset: 0,
      limit: 20,
    })
    expect(summary.types).toEqual([
      { entity_type: "brand", total: 3, complete: 0, incomplete: 3, truncated: false },
    ])
    expect(summary.count).toBe(3)
    expect(graph.mock.calls.map(([options]) => options.entity)).toEqual(["brand"])
  })

  it("stops at the scan cap and says so", async () => {
    const { container } = containerOf({ product: SUMMARY_SCAN_CAP + 500 })
    const summary = await translationSummary(container, "en", {
      entity_type: "product",
      offset: 0,
      limit: 5,
    })
    expect(summary.truncated).toBe(true)
    expect(summary.types[0]).toMatchObject({ total: SUMMARY_SCAN_CAP, truncated: true })
    expect(summary.records).toHaveLength(5)
  })

  it("measures a kind once a minute until a write clears it", async () => {
    const { container, graph } = containerOf({ brand: 2 })
    const ask = () =>
      translationSummary(container, "en", { entity_type: "brand", offset: 0, limit: 20 })
    await ask()
    await ask()
    expect(graph).toHaveBeenCalledTimes(1)
    clearTranslationSummaryCache()
    await ask()
    expect(graph).toHaveBeenCalledTimes(2)
  })
})

describe("cachedMeasure", () => {
  beforeEach(() => {
    clearTranslationSummaryCache()
  })

  it("keeps a value per language and kind for a minute", async () => {
    let now = 0
    const clock = () => now
    const measure = jest.fn(() => Promise.resolve(1))
    await cachedMeasure("en", "brand", measure, clock)
    await cachedMeasure("en", "product", measure, clock)
    now = SUMMARY_CACHE_MS - 1
    await cachedMeasure("en", "brand", measure, clock)
    expect(measure).toHaveBeenCalledTimes(2)
    now = SUMMARY_CACHE_MS
    await cachedMeasure("en", "brand", measure, clock)
    expect(measure).toHaveBeenCalledTimes(3)
  })
})
