import type { SourceProduct } from "../../../lib/migration/types"

// The fetch fails for a reason no ImageRefused names (storage, the media library)
jest.mock("../../../lib/migration/image-fetch", () => {
  const actual: object = jest.requireActual("../../../lib/migration/image-fetch")
  return {
    ...actual,
    downloadImage: jest.fn(() =>
      Promise.reject(new Error("Media asset with url: x, already exists."))
    ),
  }
})

import { MIGRATION_MODULE } from "../../../modules/migration"
import { migrateImages } from "../images"

describe("the products' pictures in a migration", () => {
  it("names a picture that failed unexpectedly in the report and goes on", async () => {
    const remembered: unknown[] = []
    const migration = {
      targetsOf: jest.fn((_source: string, kind: string) =>
        Promise.resolve(
          kind === "product"
            ? new Map([["p1", { status: "done", target_id: "prod_1" }]])
            : new Map()
        )
      ),
      remember: jest.fn((_source: string, _kind: string, items: unknown[]) => {
        remembered.push(...items)
        return Promise.resolve()
      }),
    }
    const query = {
      graph: jest.fn(() =>
        Promise.resolve({ data: [{ title: "Kutu", thumbnail: null, images: [] }] })
      ),
    }
    const container = {
      resolve: (key: string) => (key === MIGRATION_MODULE ? migration : query),
    }
    const product = {
      source_key: "p1",
      images: ["https://eski.example.com/a/kutu.webp", "https://eski.example.com/b/kutu.webp"],
    } as unknown as SourceProduct

    const { counts, problems } = await migrateImages(
      container as never,
      "wordpress:eski.example.com",
      [product],
      true,
      () => Promise.resolve(),
      // Named here: the default reads the shop's env, which a unit test has not
      "http://127.0.0.1:4100"
    )

    expect(counts).toMatchObject({ read: 2, created: 0, skipped: 2 })
    expect(problems.map((problem) => problem.key)).toEqual([
      "migration.image_not_accepted",
      "migration.image_not_accepted",
    ])
    expect(remembered).toHaveLength(2)
    expect(remembered).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "skipped" })])
    )
  })
})
